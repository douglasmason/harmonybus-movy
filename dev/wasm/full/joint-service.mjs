/** Local protocol transport. Every musical command enters production Movy DSP. */
import {transportCommand} from '../../local/move-transport.mjs';
import {createFullEngine} from './engine.mjs';
import {prepareMetadata,trackKey,jointAction,routingKeys,readableKey,validateEngineCommand} from '../../local/protocol-policy.mjs';
import {capturePayload,sealSession,validateSession,restoreCandidate} from './session.mjs';
import {observation,eventObservation} from '../../local/observations.mjs';

/** Use Chord Play's queue writer on a disposable, freshly restored engine. */
function seedConductor(engine){
 const read=key=>engine.request('get',key).value;
 const write=(key,value)=>engine.request('set',key,value);
 const depth='ch0:midi_fx1:chord_queue_depth',timing='ch0:midi_fx1:chord_timing';
 const previousDepth=read(depth),previousTiming=read(timing);
 // A fresh conductor controls harmony silently. Give this example its own audible triads.
 write('ch0:midi_fx1:render_channel','3');
 write(depth,'Touch Phrase');
 write(timing,'1 Bar');
 write('chord_queue','begin,0');
 // Home bank scale degrees, triad form. Keep harmonic intent so key changes still work.
 for(const degree of [1,5,6,4])write('chord_queue',`0,0,0,2,3,0,1,12,1,${degree-1}`);
 write('chord_queue','commit');
 const [format,token,count,ticks,empty]=read('chord_copy_info_0').split('|');
 if(format!=='qc1'||count!=='4'||ticks!=='1536'||!(Number(empty)&1))
  throw new Error('Cannot prepare four bars in the first conductor clip');
 write('cmd',`qcopy 0 0 ${token}`);
 if(!read('chord_copy_result').startsWith('Copied'))throw new Error('Could not create the conductor clip');
 // Let the saved clip drive playback, with no live queue or edited queue preferences.
 write('chord_select','off');
 write(depth,previousDepth);
 write(timing,previousTiming);
 write('cmd','clipsel 0 0');
}

export async function createJointService(raw,emit,build=null,createSurface=null){
 const {metadata,readable,enabledWrites}=prepareMetadata(raw);
 const engineOptions={expectedWasmSha256:build?.wasmSha256};
 let engine=await createFullEngine(engineOptions);
 // Browser fixture uses a production synth; the differential fixture retains probe.
 for(let track=0;track<16;track++)engine.request('set',`ch${track}:synth:module`,'nusaw');
 engine.request('step',64);
 for(let track=0;track<16;track++)for(const [key,value] of [['chorus_mix','0'],['delay_mix','0'],['volume','.6']])engine.request('set',`ch${track}:synth:${key}`,value);
 for(let track=0;track<16;track++)engine.request('set',`ch${track}:mix`,'.6,0,0,0,0');
 let audioPort=null,audioEpoch=0,audioLast=0;
 let hidden=false,blocksProcessed=0;
 let loading=false,epoch=1,snapshotSequence=0,sampleFrame=0;
 let sequence=0,recent=[],watches=[],timer=null,last=performance.now(),remainder=0,beat=0,lastSnapshot=0;
 const touches=new Map(),physical=new Set();
 const socket={readyState:1,onmessage:event=>emit(JSON.parse(event.data)),onclose:null,onerror:null,onopen:null,send,close};
 const base=['status','song_section'];
 const clipInfo=new Map();
 if(!createSurface)for(let track=0;track<4;track++)for(const key of ['role','version','travel_map','master_transpose','harmony_snapshot','harmony_source_snapshot','follower_snapshot','shared_context_snapshot','pad_view','field_outputs_view2'])base.push(`ch${track}:midi_fx1:${key}`);
 let surface=null;
 surface=createSurface?.({request,metadata:raw});
 const freshPayload=surface?capturePayload(engine,{move:surface.capture()}):null;
 function request(...args){
  const result=engine.request(...args);
  if(['step','render'].includes(args[0]))sampleFrame+=Number(args[1])*128;
  for(const packet of result.events)recent.push({...eventObservation(packet,{epoch,sequence:++sequence,sampleFrame,operation:args[0],key:args[1]}),beat});
  if(result.events.length)surface?.observeOutput?.(result.events);
  recent=recent.slice(-256);return result;
 }
 function snapshot(id){
  const params={},now=performance.now();for(const key of new Set([...base,...watches])){
   if(key.startsWith('motif_clip_info_')){
    const previous=clipInfo.get(key);if(!previous||now-previous.time>=500)clipInfo.set(key,{time:now,value:request('get',key).value});
    params[key]=clipInfo.get(key).value;
   }else params[key]=request('get',key).value;
  }
  lastSnapshot=now;
  socket.onmessage?.({data:JSON.stringify({type:'param_update',params,beat,events:recent,observation:observation(params,{epoch,sequence:++snapshotSequence,sampleFrame,build}),move:surface?.snapshot(),requestId:id})});
 }
 function cleanup(preserveContext=true){
  surface?.release(preserveContext);
  for(const note of physical)request('midi',`128,${note},0`);physical.clear();
  for(const [key,cancel] of touches)request('set',key,cancel);touches.clear();
  request('set','cmd','stop');request('set','joint_release','1');
  for(let track=0;track<16;track++)request('set',`ch${track}:synth:all_notes_off`,'1');
  flushAudio();
 }
 function flushAudio(){if(audioPort)audioPort.postMessage({type:'reset',epoch:++audioEpoch});}
 function detachAudio(){
  audioPort?.close();audioPort=null;cleanup();last=performance.now();remainder=0;
 }
 function attachAudio(port){
  detachAudio();audioPort=port;audioLast=performance.now();
  port.onmessage=({data})=>{
   if(port!==audioPort||hidden||data.type!=='pull'||data.epoch!==audioEpoch)return;
   audioLast=performance.now();surface?.tick();
   const {pcm}=request('render',8);beat+=1024/44100*2;blocksProcessed+=8;
   let peak=0;for(const sample of pcm)peak=Math.max(peak,Math.abs(sample)/32768);
   port.postMessage({type:'pcm',epoch:audioEpoch,pcm,peak},[pcm.buffer]);
  };port.start();flushAudio();start();
 }
 function mix(actor,level){
  if(!Number.isInteger(actor)||actor<0||actor>3||!Number.isFinite(level)||level<0||level>1)throw new Error('Invalid mix');
  for(let track=actor;track<16;track+=4){const values=engine.request('get',`ch${track}:mix`).value.split(',');values[0]=String(level);request('set',`ch${track}:mix`,values.join(','));}
 }
 function close(){
  if(socket.readyState!==1)return;
  detachAudio();clearInterval(timer);surface?.dispose();engine.dispose?.();
  socket.readyState=3;socket.onclose?.();
 }
 function visibility(value){hidden=value;if(hidden){cleanup();snapshot();}last=performance.now();remainder=0;}
 function start(){
  if(timer)return;last=performance.now();
  timer=setInterval(()=>{
   const now=performance.now(),elapsed=now-last;last=now;
   if(hidden||loading)return;
   surface?.tick();
   if(audioPort){
    if(now-audioLast>2000){detachAudio();emit({type:'audio_error',message:'No AudioWorklet requests for 2 seconds; tap Enable audio to resume'});}
    if(now-lastSnapshot>=40)snapshot();return;
   }
   // A suspended page stops rather than replaying a backlog of timed events.
   if(elapsed>250){cleanup();remainder=0;snapshot();return;}
   remainder+=elapsed*44.1;const blocks=Math.floor(remainder/128);remainder-=blocks*128;
   if(blocks){beat+=blocks*128/44100*2;request('step',blocks);blocksProcessed+=blocks;}
   if(now-lastSnapshot>=40)snapshot();
  },surface?5:40);
 }
 function send(encoded){
  if(socket.readyState!==1)return;
  queueMicrotask(()=>{
   if(socket.readyState!==1)return;
   try{
    const message=JSON.parse(encoded);
    if(message.type==='move_song'){
     if(!surface)throw new Error('Move surface is unavailable');
     surface.songAction(message.action,message.value);
    }else if(message.type==='move_midi'){
     if(!surface)throw new Error('Move surface is unavailable');
     surface.input(message.data);
    }else if(message.type==='move_panel'){
     if(!surface)throw new Error('Move surface is unavailable');
     surface.selectPanel(message.token,message.index);
    }else if(message.type==='move_mode'){
     if(!surface)throw new Error('Move surface is unavailable');
     surface.selectMode(message.previous,message.mode);
    }else if(message.type==='move_scale_mic'){
     if(!surface)throw new Error('Move surface is unavailable');
     if(typeof message.action!=='string'||message.action.length>24)throw new Error('Invalid scale action');
     surface.scaleMic(message.action,message.value);
    }else if(message.type==='move_comp_source'){
     if(!surface)throw new Error('Move surface is unavailable');
     surface.setCompSource(message.group,message.source);
    }else if(message.type==='set_param'){
     const key=String(message.key??'').replace(/^overtake_dsp:/,''),value=String(message.value??'');
     if(value.length>1024||/[\r\n\t]/.test(value))throw new Error('Invalid value');
     const match=trackKey.exec(key);
     if(key!=='cloud_action'&&!routingKeys.has(key)&&(!match||(!enabledWrites.has(match[2])&&!jointAction.test(match[2]))))throw new Error('Parameter unavailable');
     if(match&&jointAction.test(match[2])){
      if(/(?:^|\|)(?:Down|Touch|Knob)/.test(value))touches.set(key,(value.includes('|')?value.split('|')[0]+'|':'')+'Cancel');
      else if(/(?:Up|Cancel)/.test(value))touches.delete(key);
     }
     request('set',key,value);
    }else if(message.type==='dev_midi'){
     const data=message.data;
     if(!Array.isArray(data)||data.length!==3||data.some(value=>!Number.isInteger(value)))throw new Error('Invalid MIDI');
     request('midi',data.join(','));
     if(data[0]===144&&data[2])physical.add(data[1]);else if(data[0]===128||data[0]===144)physical.delete(data[1]);
    }else if(message.type==='dev_transport'){
     const {action,mask,overwrite}=message;let command;
     if(action==='play'||action==='stop')command=transportCommand(action);
     else if(action==='record'&&Number.isInteger(mask)&&mask>0&&mask<=65535&&Number.isInteger(overwrite)&&overwrite>=0&&overwrite<=65535&&(overwrite&mask)===overwrite)command=`jrec ${mask} ${overwrite}`;
     else throw new Error('Invalid transport');
     // Play must close a take before restarting: production play() alone retains recording.
     if(action==='stop')cleanup();else {if(action==='play'&&/(?:^| )(?:rec|cin)=1(?: |$)/.test(engine.request('get','status').value))cleanup();request('set','cmd',command);}
     clipInfo.clear();
    }else if(message.type==='dev_engine_edit')request('set','cmd',validateEngineCommand(message.value));
    else if(message.type==='dev_watch'){
     if(!Array.isArray(message.keys)||message.keys.length>64||message.keys.some(key=>!readableKey(key,readable)))throw new Error('Invalid watch');
     watches=[...new Set(message.keys)];
    }else if(message.type==='dev_release')cleanup();
    else if(!['subscribe_tool','refetch_tool','subscribe','get_hierarchy'].includes(message.type))throw new Error('Unsupported message');
    snapshot(message.id);start();
   }catch(error){socket.onmessage?.({data:JSON.stringify({type:'error',message:error.message})});}
  });
 }
 async function save(ui){
  if(/(?:^| )play=1/.test(engine.request('get','status').value))throw new Error('Stop playback before saving a session');
  if(physical.size||touches.size||surface?.isHeld())throw new Error('Release held controls before saving');
  return sealSession(capturePayload(engine,surface?{...ui,move:surface.capture()}:ui),build??{harmonybus:raw.version});
 }
 async function open(session,newSession=false,starter){
  await validateSession(session);
  surface?.validate(session.payload.ui.move);
  loading=true;
  let candidate;
  try{
   candidate=await createFullEngine(engineOptions);
   const ui=await restoreCandidate(candidate,session);
   if(newSession)candidate.request('set','cmd',`dq ${JSON.parse(ui.move.state).defaultQuant}`);
   if(newSession&&starter==='I-V-vi-IV')seedConductor(candidate);
   cleanup(false);const previous=engine;engine=candidate;candidate=null;previous.dispose?.();
   surface?.restore(ui.move);
   epoch++;clipInfo.clear();recent=[];last=performance.now();remainder=0;beat=0;sampleFrame=0;
   snapshot();return ui;
  }finally{candidate?.dispose?.();loading=false;last=performance.now();}
 }
 async function newSession({starter,...ui}={}){
  if(!surface)throw new Error('New session requires the Move surface');
  const payload=structuredClone(freshPayload);payload.ui={...ui,move:surface.fresh()};
  return open(await sealSession(payload,build??{harmonybus:raw.version}),true,starter);
 }
 return {metadata,socket,visibility,attachAudio,detachAudio,mix,save,open,newSession,read:key=>engine.request('get',key).value,stats:()=>({blocksProcessed,sequence,epoch,audioClock:!!audioPort,move:surface?.diagnostic()})};
}
