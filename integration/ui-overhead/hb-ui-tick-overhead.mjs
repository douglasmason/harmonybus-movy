import './hb-chord-pad-feedback.mjs';
import assert from 'node:assert/strict';
const chord=await import('../dist/esm/seq/chord-play.js');
const {seqState}=await import('../dist/esm/seq/state.js');
const usage=await import('../dist/esm/app/interface-usage.js');
let now=1000000;Date.now=()=>now;
chord.setChordEnabled(true);seqState.playing=false;seqState.recording=false;
globalThis.tick();
const page=chord.chordPage(),pageTick=page.tick;
page.tick=()=>{now+=7;pageTick();};
const log=console.log,messages=[];
console.log=(...args)=>messages.push(args.join(' '));
const files=new Map();
usage.initInterfaceUsage();
globalThis.host_write_file=(path,text)=>{now+=5;files.set(path,text);};
globalThis.host_read_file=path=>files.get(path)??null;
try{
    // Two windows guarantee one complete 120-tick sample, regardless of fixture ticks.
    for(let index=0;index<240;index++){
        now+=100;
        usage.usageAction('usage_export',true);
        globalThis.tick();
    }
}finally{console.log=log;page.tick=pageTick;}
const phases=messages.filter(line=>line.includes('perf_phase'));
const totals=messages.filter(line=>line.includes('perf_ipc'));
const lastPhases=phases.at(-1),lastTotal=totals.at(-1);
assert(lastPhases&&lastTotal,'whole app tick emits profiler samples');
assert.equal(Number(/chords=([\d.]+)/.exec(lastPhases)?.[1]),7,'Chord Play prelude is timed');
assert.equal(Number(/usage=([\d.]+)/.exec(lastPhases)?.[1]),10,'usage journal and report writes are timed');
assert(Number(/tick_ms=([\d.]+)/.exec(lastTotal)?.[1])>=17,'total includes work before tickBody and after it');
console.log('UI whole-tick timing: '+lastPhases+' / '+lastTotal);

// A subsequent tick must not erase the bottom of the Chord Play footer.
const oldFill=globalThis.fill_rect,rectangles=[];
globalThis.fill_rect=(...args)=>{rectangles.push(args);oldFill(...args);};
try{
    for(let frame=0;frame<4;frame++){now+=100;globalThis.tick();}
    assert(!rectangles.some(([x,y,width,height])=>x===0&&y===60&&width===128&&height===4),
        'generic clip strip cannot repaint across the Chord Play footer');
}finally{globalThis.fill_rect=oldFill;}

// Exercise the production external MIDI router and the full app tick with a
// deterministic Chord Play delay. This measures ordering, not USB/audio latency.
const {setFlag}=await import('../dist/esm/seq/flags.js');
const {setPhase}=await import('../dist/esm/seq/set-session.js');
const {portFor}=await import('../dist/esm/track/registry.js');
const {selectTrack}=await import('../dist/esm/track/focus.js');
const {keyboardState}=await import('../dist/esm/keyboard/state.js');
const {parseStatusForTest}=await import('../dist/esm/seq/engine.js');
const {generatorSelectedTrack}=await import('../dist/esm/seq/comp-generator.js');
const calls=[],writes=[];
let acknowledge=true,remote='';
globalThis.move_midi_external_send=()=>{calls.push('USB');return true;};
globalThis.host_ext_midi_remap_set=globalThis.host_ext_midi_remap_enable=globalThis.host_external_surface=()=>true;
setPhase('ready');selectTrack(5);keyboardState.layout=0;keyboardState.octave.fill(4);
setFlag('hblaunchpad',2);
for(let frame=0;frame<12;frame++){now+=100;globalThis.tick();}
const panel=chord.chordPage(),update=panel.tick;
panel.tick=()=>{calls.push('page');now+=7;update();};
const blocking=globalThis.host_module_set_param_blocking,read=globalThis.host_module_get_param;
globalThis.host_module_set_param_blocking=(key,value,timeout)=>{
    if(!key.startsWith('surface_')){calls.push(key);return blocking(key,value,timeout);}
    calls.push(key);writes.push({key,value,timeout,at:now});return acknowledge;
};
globalThis.host_module_get_param=key=>{calls.push(key);return key==='cloud_actions'?remote:read(key);};
for(let track=0;track<16;track++){
    const port=portFor(track),get=port.getParam;
    port.getParam=key=>{
        calls.push(key);
        if(key==='midi_fx1:chord_strings_view')return 'hs1,60,64,67,71,72,76,79,83,84,88,91,95,96,100,103,107';
        return get(key);
    };
}
const startFrame=()=>{now+=100;calls.length=0;writes.length=0;};
const message=globalThis.onMidiMessageExternal;
const batch=()=>writes[0].value.split(';').map(row=>row.split(',').map(Number));
startFrame();
const pressed=now;
message([144,11,111]);message([128,11,0]);message([144,11,105]);
assert.deepEqual(calls,[],'MIDI callbacks only queue notes');
globalThis.tick();
assert.equal(writes.length,1,'a rapid repeat fits one transport call');
assert.equal(calls[0],'surface_events','notes precede priority pad reads, page updates and USB feedback');
assert(calls.includes('page')&&calls.includes('midi_fx1:pad_view'),'busy feedback still runs');
assert.equal(writes[0].at-pressed,0,'the injected 7 ms panel stall did not delay input');
assert.deepEqual(batch().map(row=>[row[2],row[3],row[5]]),[[144,11,111],[128,11,0],[144,11,105]]);
startFrame();acknowledge=false;message([128,11,0]);globalThis.tick();
assert.equal(writes.length,1,'one blocked release attempt per tick');
assert.equal(writes[0].timeout,8,'the bounded transport wait is unchanged');
assert.equal(calls[0],'surface_events');
assert.equal(batch()[0][2],128);
assert(!calls.some(key=>key==='USB'||key.includes('surface_view')),'no Launchpad feedback on a stalled release');
const retry=writes[0].value;
startFrame();acknowledge=true;globalThis.tick();
assert.deepEqual(writes.map(write=>write.value),[retry],'the next tick retries the same release serial');

// The remote poll happens after the early drain. On idle ticks its Harp
// events still go out immediately. A simultaneous repeat cannot add a wait.
const actor=generatorSelectedTrack();
const poll=action=>{
    parseStatusForTest('cloudremote=1');
    remote='harp '+actor+' '+action;
    globalThis.tick();
    remote='';
};
startFrame();poll('watch');
startFrame();poll('down test 2 100');
assert.equal(writes.length,1,'the first remote note is sent in the same tick');
assert.deepEqual(batch()[0].slice(2,5),[144,258,62]);
startFrame();message([144,11,99]);poll('off test');
assert.equal(writes.length,1,'only the priority batch can spend a wait this tick');
assert.equal(batch()[0][3],11);
assert(!calls.some(key=>key==='USB'||key.includes('surface_view')),'feedback defers to the pending Harp release');
startFrame();globalThis.tick();
assert.equal(writes.length,1);
assert.deepEqual(batch()[0].slice(2,5),[128,258,62],'the Harp release leads the next tick');
assert.equal(calls[0],'surface_events');

startFrame();acknowledge=false;message([144,12,88]);globalThis.tick();
assert.equal(writes.length,1);
startFrame();setFlag('hblaunchpad',0);globalThis.tick();
assert.deepEqual(writes.map(write=>write.key),['surface_release_source'],'disable cancels the stalled onset before retry');
assert.equal(calls[0],'surface_release_source','cancellation precedes teardown and feedback');
startFrame();acknowledge=true;globalThis.tick();
assert.deepEqual(writes.map(write=>write.key),['surface_release_source'],'no stale notes on recovery');

// FM1 owns its channel independently. On a mode change, its cancellation
// must run before the early shared send, even when Launchpad is disabled.
startFrame();setFlag('hbfm1channel',2);globalThis.tick();
startFrame();message([145,60,80]);setFlag('hbfm1channel',0);globalThis.tick();
assert.deepEqual(writes.map(write=>write.key),['surface_release_source']);
assert.equal(writes[0].value.split(',')[0],'1');
console.log('Surface priority: one ordered on/off/on batch before 7 ms panel delay, bounded retry and remote Harp passed');
