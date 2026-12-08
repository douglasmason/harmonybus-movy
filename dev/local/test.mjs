import test from 'node:test';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import WebSocket from 'ws';
import {Processor} from './processor.mjs';
import {startServer} from './server.mjs';
const directory=fileURLToPath(new URL('./build',import.meta.url));
const metadata=JSON.parse(await readFile(resolve(directory,'modules/midi_fx/harmonybus/module.json'),'utf8'));
async function connect(port){const socket=new WebSocket(`ws://127.0.0.1:${port}/ws/remote-ui`);await once(socket,'open');return socket}
async function request(socket,message){const response=once(socket,'message');socket.send(JSON.stringify(message));return JSON.parse(String((await response)[0]))}
const surface=(serial,track,status,address,pitch,velocity)=>({type:'set_param',key:'overtake_dsp:surface_events',value:[serial,track,status,address,pitch,velocity,0,-1,0].join(',')});

test('timed native steps advance the ordinary engine and bound the sample reply',async()=>{
  const processor=new Processor(directory);
  try {
    const before=await processor.request('step',0);
    for(const invalid of [0,129,'1.5','4oops']){
      const reply=await processor.request('step_timed',invalid);
      assert.equal(reply.ok,false);
      assert.equal(reply.beat,before.beat);
    }
    const reply=await processor.request('step_timed',128);
    assert.equal(reply.value.length,128);
    assert(reply.value.every(duration=>Number.isFinite(duration)&&duration>=0));
    assert(Math.abs(reply.beat-before.beat-128*128/44100*2)<1e-9);
  }finally{processor.close();}
});

test('WebSocket commands match production native state and MIDI; disconnect releases holds',{timeout:30000},async()=>{
  const service=await startServer({port:0,realtime:false});const direct=new Processor(directory);const socket=await connect(service.port);
  try {
    await direct.request('snapshot');
    const initial=await request(socket,{type:'subscribe_tool'});
    assert.equal(initial.params['ch0:midi_fx1:version'],metadata.version);
    const messages=[surface(1,0,144,12,60,100),surface(2,0,144,16,64,100),surface(3,0,144,19,67,100),{type:'dev_step',blocks:256},surface(4,1,144,44,60,100),{type:'dev_step',blocks:256},surface(5,0,128,12,60,0),surface(6,0,128,16,64,0),surface(7,0,128,19,67,0),surface(8,0,144,14,62,100),surface(9,0,144,17,65,100),surface(10,0,144,21,69,100),{type:'dev_step',blocks:256},surface(11,1,128,44,60,0),{type:'dev_step',blocks:256}];
    const expected=[];let final;let followed=false;
    for(const message of messages) {
      const operation=message.type==='dev_step'?await direct.request('step',message.blocks):await direct.request('set',message.key.replace('overtake_dsp:',''),message.value);
      expected.push(...operation.events);const snapshot=await direct.request('snapshot');expected.push(...snapshot.events);
      final=await request(socket,message);
      assert.notEqual(final.type,'error',final.message);followed ||= final.params['ch1:midi_fx1:follower_snapshot'].includes('D4');
      assert.deepEqual(Object.fromEntries(Object.entries(final.params).filter(([key])=>key!=="status")),Object.fromEntries(Object.entries(snapshot.value).filter(([key])=>key!=="status")));assert.equal(final.params.status.split(" chcost=")[0],snapshot.value.status.split(" chcost=")[0]);assert.deepEqual(final.events.map(event=>event.packet),expected);
    }
    assert.ok(expected.some(packet=>(packet[1]&240)===144),'real note output');assert.ok(followed,'held C follows D minor to D');
    assert.ok(final.params['ch0:midi_fx1:harmony_snapshot'].includes('Dm'),'real chord changed');
    const rejected=await request(socket,{type:'set_param',key:'state',value:'movy1'});assert.equal(rejected.type,'error');
    assert.equal((await request(socket,{type:'dev_watch',keys:['ch1:midi_fx1:state']})).type,'error');
    assert.equal((await request(socket,{type:'dev_watch',keys:Array(65).fill('ch1:midi_fx1:role')})).type,'error');
    const watched=await request(socket,{type:'dev_watch',keys:['ch1:midi_fx1:render_channel']});
    assert.equal(watched.params['ch1:midi_fx1:render_channel'],'2');
    await request(socket,{type:'dev_watch',keys:[]});
    const held=await request(socket,surface(12,1,144,44,60,100));
    assert.ok(held.events.length>0);
    socket.close();await once(socket,'close');
    const monitor=await connect(service.port);
    const released=await request(monitor,{type:'subscribe_tool'});
    const balances=new Map();
    for(const {packet} of released.events) {
      const status=packet[1]&240;const identity=`${packet[1]&15}:${packet[2]}`;
      if(status===144&&packet[3])balances.set(identity,(balances.get(identity)??0)+1);
      if(status===128||(status===144&&!packet[3]))balances.set(identity,(balances.get(identity)??0)-1);
    }
    assert.ok([...balances.values()].every(count=>count===0),`unbalanced notes: ${JSON.stringify([...balances])}`);
    monitor.close();
  } finally {socket.close();direct.close();await service.close()}
});

test('native instances have isolated HB shared global state',{timeout:10000},async()=>{
  const first=new Processor(directory),second=new Processor(directory);
  try{
    await first.request('set','ch0:midi_fx1:master_transpose','D');
    assert.equal((await first.request('get','ch0:midi_fx1:master_transpose')).value,'D');
    assert.equal((await second.request('get','ch0:midi_fx1:master_transpose')).value,'As Played');
  }finally{first.close();second.close()}
});

test('current Field Outputs controls reach native HB and preserve latch/release semantics',{timeout:10000},async()=>{
  const service=await startServer({port:0,realtime:false});const socket=await connect(service.port);
  const set=async(key,value)=>{
    const response=await request(socket,{type:'set_param',key:`ch1:midi_fx1:${key}`,value:String(value)});
    assert.notEqual(response.type,'error',response.message);return response;
  };
  const frame=value=>'fo1,'+[value,...Array(15).fill(-1)].join(',');
  const snapshot=response=>response.params['ch1:midi_fx1:field_outputs_view2'].split(',').slice(1).map(Number);
  try {
    await set('field_glide',0);await set('field_override',1);
    await set('field_outputs_remote',frame(7500));
    await request(socket,{type:'dev_step',blocks:1});
    await set('field_output_finish','1,0,7500');
    const latched=snapshot(await set('field_outputs_remote',frame(-1)));
    assert.equal(latched[4],7500);assert.equal(latched[52]&1,1);
    await request(socket,{type:'dev_step',blocks:512});
    assert.equal(snapshot(await request(socket,{type:'refetch_tool'}))[4],7500,'latch survives lease timeout');
    const cleared=snapshot(await set('field_output_clear',16));assert.equal(cleared[52],0);
    await set('field_override',0);await set('field_outputs_remote',frame(2500));
    await request(socket,{type:'dev_step',blocks:1});
    socket.close();await once(socket,'close');
    const monitor=await connect(service.port);
    const released=snapshot(await request(monitor,{type:'subscribe_tool'}));
    assert.equal(released[52],0,'disconnect must not latch');
    assert.equal(released[4],released[3],'disconnect returns output to underlying field');
    monitor.close();
  } finally {socket.close();await service.close()}
});

test('physical Joint pads keep one controller and cancel original touch owners on disconnect',{timeout:10000},async()=>{
 const service=await startServer({port:0,realtime:false});const socket=await connect(service.port),observer=await connect(service.port);
 const calls=[];const native=service.processor.request.bind(service.processor);
 service.processor.request=(...args)=>{calls.push(args);return native(...args);};
 try {
  const map=Array.from({length:32},()=> '12,48,-1,3').join(';');
  assert.notEqual((await request(socket,{type:'set_param',key:'joint_map',value:map})).type,'error');
  const watched=await request(socket,{type:'dev_watch',keys:['ch12:midi_fx1:pad_output']});assert.notEqual(watched.type,'error');
  assert.equal((await request(socket,{type:'dev_midi',data:[144,200,100]})).type,'error');
  assert.equal((await request(observer,{type:'dev_midi',data:[144,68,100]})).type,'error','second browser cannot take pad ownership');
  await request(socket,{type:'dev_midi',data:[144,68,100]});
  const sounding=await request(socket,{type:'dev_step',blocks:16});assert.equal(sounding.params['ch12:midi_fx1:pad_output'],'po1,48');
  await request(socket,{type:'set_param',key:'ch15:midi_fx1:joint_pad_approach_touch_5',value:'36864|Down'});
  socket.terminate();await once(socket,'close');
  await request(observer,{type:'dev_watch',keys:['ch12:midi_fx1:pad_output']});
  const released=await request(observer,{type:'dev_step',blocks:512});assert.equal(released.params['ch12:midi_fx1:pad_output'],'po1');
  assert(calls.some(args=>args[0]==='set'&&args[1]==='ch15:midi_fx1:joint_pad_approach_touch_5'&&args[2]==='36864|Cancel'),'cancel preserves the original actor mask');
  assert(calls.some(args=>args[0]==='midi'&&args[1]==='128,68,0'),'disconnect emits physical release');
 } finally {socket.close();observer.close();await service.close();}
});

test('native Joint recording stores physical input and replays it; transport is exclusive',{timeout:15000},async()=>{
  const service=await startServer({port:0,realtime:false});
  const socket=await connect(service.port),observer=await connect(service.port);
  try {
    for(const action of ['play;stop','load'])assert.equal((await request(socket,{type:'dev_transport',action})).type,'error');
    for(const [mask,overwrite] of [[0,0],[65536,0],[1,2],[1.5,0]])assert.equal((await request(socket,{type:'dev_transport',action:'record',mask,overwrite})).type,'error');
    await request(socket,{type:'set_param',key:'joint_map',value:Array(32).fill('0,60,-1,0').join(';')});
    let response=await request(socket,{type:'dev_transport',action:'record',mask:1,overwrite:1});
    assert.notEqual(response.type,'error',response.message);
    assert.match(response.params.status,/cin=1 /,'record from stopped uses native count-in');
    assert.equal((await request(observer,{type:'dev_transport',action:'stop'})).type,'error');
    response=await request(socket,{type:'dev_step',blocks:1200});
    assert.match(response.params.status,/rec=1 /);
    assert.match(response.params.status,/cin=0 /);
    await request(socket,{type:'dev_midi',data:[144,68,100]});
    await request(socket,{type:'dev_step',blocks:64});
    await request(socket,{type:'dev_midi',data:[128,68,0]});
    await request(socket,{type:'dev_transport',action:'stop'});
    await request(socket,{type:'dev_step',blocks:16});
    const state=(await service.processor.request('get','persistent_state')).value;
    const clip=state.split('\n').find(line=>line.startsWith('cl 0 0 '));
    assert.match(clip,/\d+:\d+:60:100:/,'recorded clip contains original pad input');
    const events=[];const original=service.processor.onResult;
    service.processor.onResult=result=>{events.push(...result.events);original(result);};
    await request(socket,{type:'dev_transport',action:'play'});
    response=await request(socket,{type:'dev_step',blocks:1500});
    assert.match(response.params.status,/play=1 /);
    assert(events.some(packet=>(packet[1]&240)===144&&packet[2]===60&&packet[3]>0),'native recorded clip replays through HB');
    socket.terminate();await once(socket,'close');
    for(let attempt=0;attempt<50;attempt++){
      response=await request(observer,{type:'subscribe_tool'});
      if(response.params.status.includes('play=0 '))break;
      await new Promise(resolve=>setTimeout(resolve,20));
    }
    assert.match(response.params.status,/play=0 /,'controller disconnect stops transport');
    assert.match(response.params.status,/rec=0 /);
  } finally {socket.close();observer.close();await service.close();}
});

test('Chord Strings resolves actual surface input through the native chain and retains overlapping owners',async()=>{
  const processor=new Processor(directory);
  let serial=0;
  const surfaceEvent=(track,status,address,pitch)=>processor.request('set','surface_events',
    [++serial,track,status,address,pitch,status===128?0:96,0,-1,0].join(','));
  const emitted=async()=> (await processor.request('step',32)).events
    .filter(packet=>(packet[1]&15)===2).map(packet=>packet.slice(1,3));
  try {
    const actor='ch2:midi_fx1:';
    for(const [key,value] of [['chord_mode','Off'],['arp_playback','Together'],['rhythm_gen_pattern','Off'],
      ['content_map','Chord Strings'],['chord_form','Follow Detected'],['chord_inversion','Root'],
      ['chord_register','0'],['boundary_buffer_ms','0 ms']])await processor.request('set',actor+key,value);
    for(const pitch of [60,64,67,71])await surfaceEvent(0,144,pitch,pitch);
    await processor.request('step',256);
    assert.equal((await processor.request('get',actor+'chord_strings_view')).value,
      'hs1,60,64,67,71,72,76,79,83,84,88,91,95,96,100,103,107');
    for(let string=0;string<4;string++)await surfaceEvent(2,144,256+string,60+string);
    assert.deepEqual(await emitted(),[60,64,67,71].map(pitch=>[146,pitch]));
    // External keyboard holds the E string independently of the remote hand.
    await surfaceEvent(2,144,128+61,61);
    assert.deepEqual(await emitted(),[]);
    for(let string=0;string<4;string++)await surfaceEvent(2,128,256+string,60+string);
    assert.deepEqual(await emitted(),[60,67,71].map(pitch=>[130,pitch]));
    await surfaceEvent(2,128,128+61,61);
    assert.deepEqual(await emitted(),[[130,64]]);
  }finally{processor.close();}
});

test('a physical pad and remote string share sound and the entire recorded duration',async()=>{
  for(const first of ['pad','remote']){
    const processor=new Processor(directory);
    let serial=0;
    const surface=(track,status,address,pitch,velocity)=>processor.request('set','surface_events',
      [++serial,track,status,address,pitch,velocity,0,-1,0].join(','));
    const gesture=async(owner,on)=>{
      if(owner==='remote')await surface(2,on?144:128,257,61,on?96:0);
      else{
        await processor.request('midi',[on?144:128,68,on?99:0].join(','));
        await processor.request('set','cmd',on?'non 2 61 99 68':'nof 2 61 68');
      }
    };
    const render=async blocks=>(await processor.request('step',blocks)).events
      .filter(packet=>(packet[1]&15)===2).map(packet=>[packet[1],packet[2]]);
    try{
      for(const [key,value] of [['content_map','Chord Strings'],['chord_form','Follow Detected'],
        ['chord_inversion','Root'],['chord_register','0']])await processor.request('set','ch2:midi_fx1:'+key,value);
      for(const pitch of [60,64,67,71])await surface(0,144,pitch,pitch,94);
      await render(256);
      await processor.request('set','padmap',[2,...Array(32).fill(61)].join(','));
      await processor.request('set','cmd','jrec 4 4');
      await render(1200);
      const second=first==='pad'?'remote':'pad';
      await gesture(first,true);assert.deepEqual(await render(32),[[146,64]]);
      await gesture(second,true);assert.deepEqual(await render(32),[]);
      await gesture(first,false);assert.deepEqual(await render(64),[]);
      await gesture(second,false);assert.deepEqual(await render(1),[[130,64]]);
      await processor.request('set','cmd','stop');
      const clip=(await processor.request('get','persistent_state')).value.split('\n').find(row=>row.startsWith('cl 2 0 '));
      const notes=clip.split(' ').slice(5);
      assert.equal(notes.length,1,'record a single continuous gesture');
      const [,duration,pitch,velocity]=notes[0].split(':').map(Number);
      assert.equal(pitch,61);assert.equal(velocity,first==='pad'?99:96);
      assert.equal(duration,72,'128 blocks at 44.1 kHz and 120 BPM after tick rounding');
    }finally{processor.close();}
  }
});
