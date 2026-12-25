import assert from 'node:assert/strict';
import { installEnv } from './env.mjs';
installEnv();
const { launchpadIndex, launchpadNote, sysexPackets, buildSurfaceCells, previewPayload, legacyColor, surfaceFirstRow } = await import('../dist/esm/surfaces/protocol.js');
const { buildPadMap } = await import('../dist/esm/keyboard/layouts.js');
for (const model of [1, 2, 3]) {
    for (let index = 0; index < 64; index++) assert.equal(launchpadIndex(model, launchpadNote(model, index)), index);
    assert.equal(launchpadIndex(model, model === 1 ? 8 : 19), -1, 'side buttons have no note assignment');
}
assert.equal(launchpadNote(1, 0), 112);assert.equal(launchpadNote(1, 56), 0);
assert.equal(launchpadNote(2, 0), 11);assert.equal(launchpadNote(2, 56), 81);
const unpack = packets => packets.flatMap((_, index) => index % 4 === 0 ? packets.slice(index + 1, index + 1 + (packets[index] === 4 ? 3 : packets[index] - 4)) : []);
for (let length = 8; length <= 48; length++) {
    const bytes = [240, ...new Array(length - 2).fill(0), 247];
    assert.deepEqual(unpack(sysexPackets(bytes)), bytes, 'SysEx zero data and final CIN are preserved');
}
for (let mode = 0; mode < 2; mode++) for (let layout = 0; layout < 4; layout++) {
    const move = buildPadMap(mode, layout, 0, 48);
    const external = buildPadMap(mode, layout, 0, 48, 8, surfaceFirstRow(layout));
    const moveStart=layout===3?0:16;
    assert.deepEqual([...external.slice(moveStart, moveStart+32)], [...move], 'the Move layout remains intact inside the extended surface');
    const cells = buildSurfaceCells(external, layout, mode === 0 && layout === 1);
    assert.equal(cells.length, 64);
    if (layout === 3) { assert.equal(cells[8].target, 48);assert.equal(cells[24].row, 3);assert.equal(cells[40].target, 60); }
    if (layout === 2) { assert.equal(cells[8].target, 36);assert.equal(cells[24].target, 48);assert.equal(cells[56].target,72); }
    if (layout === 1 && mode===0) {assert.equal(cells[0].pitch,36);assert.equal(cells[48].pitch,72);}
    if (layout === 1 && mode===1) {assert.equal(cells[0].pitch,24);assert.equal(cells[56].pitch,108);}
    for (let bank = 0; bank < 2; bank++) assert.equal(previewPayload(cells.slice(bank * 32, bank * 32 + 32), layout >= 2).length, 164);
}
assert.equal(legacyColor(118, false, false, false, false), 28);
assert.equal(legacyColor(0, false, false, true, false), 60);

const { tickLaunchpad, onMidiMessageExternal, unloadLaunchpad } = await import('../dist/esm/surfaces/launchpad.js');
const { setFlag } = await import('../dist/esm/seq/flags.js');
const { appState } = await import('../dist/esm/app/state.js');
const { keyboardState } = await import('../dist/esm/keyboard/state.js');
const { portFor } = await import('../dist/esm/track/registry.js');
await import('../dist/esm/app/globals.js');
const { seqEngineTick } = await import('../dist/esm/seq/engine.js');
const { setPhase } = await import('../dist/esm/seq/set-session.js');
const { tick } = await import('../dist/esm/app/tick.js');
const sent = [], claims = [], midi = [], writes = [];
const frame = () => '145,145,145,1,2741,2,0,3,2,0|piano1,1';
globalThis.move_midi_external_send = packets => { sent.push([...packets]); return true; };
globalThis.host_ext_midi_remap_set = (input, output) => { claims.push([input, output]); return true; };
globalThis.host_ext_midi_remap_enable = () => true;
globalThis.host_external_surface = () => true;
setFlag('hblaunchpad', 1);
tickLaunchpad(0);tickLaunchpad(10);tickLaunchpad(20);
assert.deepEqual(claims[0], [0, 254], 'raw channel 1 notes are blocked at the host');
assert.deepEqual(sent[0], [11, 176, 0, 0]);assert.deepEqual(sent[1], [11, 176, 0, 1]);
unloadLaunchpad();assert.deepEqual(claims.at(-1), [0, -1], 'teardown releases only the owned channel');
const { installMockEngine } = await import('./mock-engine.mjs');
const engine = installMockEngine();
const { selectTrack } = await import('../dist/esm/track/focus.js');
const { seqState } = await import('../dist/esm/seq/state.js');
seqEngineTick();setPhase('ready');
for (let ownerTrack = 0; ownerTrack < 16; ownerTrack++) {
    const port = portFor(ownerTrack);
    port.setParam = (key, value) => { writes.push([ownerTrack, key, value]); return true; };
    port.sendMidi = (status, note, value) => { midi.push([ownerTrack, status, note, value]); };
    port.getParam = key => key.includes('surface_view') ? frame() : '';
}
keyboardState.mode = 1;keyboardState.layout = 3;keyboardState.scale = 0;keyboardState.rootPc = 0;
keyboardState.octave.fill(4);selectTrack(0);seqState.sessionMode = true;seqState.fullVelocity = false;
setFlag('hblaunchpad', 1);tickLaunchpad(30);tickLaunchpad(40);tickLaunchpad(50);
onMidiMessageExternal([144, 112, 87]);
assert.deepEqual(midi.at(-1), [0, 144, 48, 87], 'selected target plays with velocity while Move is in clip view');
selectTrack(3);tickLaunchpad(120);
onMidiMessageExternal([160, 112, 45]);
assert.deepEqual(midi.at(-1), [0, 160, 48, 45], 'pressure follows its original owner after a track switch');
onMidiMessageExternal([144, 112, 0]);
assert.deepEqual(midi.at(-1), [0, 128, 48, 0], 'velocity-zero release uses the press owner');
assert(engine.ops.some(operation => operation.startsWith('npr 0 48 45')), 'pressure enters the existing recording path');
onMidiMessageExternal([144, 96, 100]);
assert(writes.some(([ownerTrack, key, value]) => ownerTrack === 3 && key.endsWith('hb_movy_input_approach') && value === '80,-32,0'));
assert.deepEqual(midi.at(-1), [3, 144, 80, 100]);
const repeatStart = midi.length;
onMidiMessageExternal([144, 96, 110]);
assert.deepEqual(midi.slice(repeatStart), [[3, 128, 80, 0], [3, 144, 80, 110]], 'same-pad repeats retrigger in arrival order');
const ignoredStart = midi.length;
onMidiMessageExternal([145, 96, 100]);onMidiMessageExternal([144, 120, 100]);
assert.equal(midi.length, ignoredStart, 'other channels and side buttons do not enter the grid');
unloadLaunchpad();assert.deepEqual(midi.at(-1), [3, 128, 80, 0]);
console.log('Launchpad: all layouts, protocol framing, clip-view play, pressure ownership, recording, repeat hits and teardown pass');

// Exercise actual HB page assignments, Copy mode changes, and shared touch ownership.
const { readFileSync } = await import('node:fs');
const contract = JSON.parse(readFileSync(process.env.HB_MODULE, 'utf8'));
const { schwungPageFor, schwungGridReload } = await import('../dist/esm/renderer/schwung-grid.js');
const { seqHandleButtonCc } = await import('../dist/esm/seq/router-buttons.js');
const { VIEW_KNOBS, VIEW_CPU } = await import('../dist/esm/app/state.js');
const { beginSurfaceControl, toggleSurfaceLatch, surfaceControlLights } = await import('../dist/esm/surfaces/controls.js');
const values = new Map(contract.capabilities.chain_params.map(param => [param.key, String(param.default ?? param.options?.[0] ?? '0')]));
values.set('motion_gesture_binding_1', '1,0,0,0,350,0,0,1');
values.set('motion_lights', [0,0,0,...new Array(16).fill(1)].join(','));
const controlPort = portFor(0);
controlPort.getParam = key => key === 'midi_fx1_module' ? 'harmonybus' : key.endsWith(':chain_params') ? JSON.stringify(contract.capabilities.chain_params) :
    key.endsWith(':ui_hierarchy') ? JSON.stringify(contract.capabilities.ui_hierarchy) : key.includes('surface_view') ? frame() : values.get(key.split(':').at(-1)) ?? '';
controlPort.getMany = keys => keys.map(key => controlPort.getParam(key));
controlPort.setParam = (key, value) => { writes.push([0,key,value]); return true; };
selectTrack(0);schwungGridReload();appState.currentView = VIEW_KNOBS;seqState.sessionMode = false;seqState.loopMode = false;
appState.shiftHeld = false;seqState.recording = false;seqState.countingIn = false;seqState.trackSelectHold = false;
appState.trackChainIndex[0] = 0;setFlag('hbsteprow', 0);keyboardState.layout = 0;
let page = schwungPageFor(0, 'midi_fx1');assert(page.ready);
const {cycleHbStepMode: copyTap}=await import('../dist/esm/renderer/schwung-page.js'); // retained legacy assignment coverage
copyTap();page = schwungPageFor(0, 'midi_fx1');assert.equal(page.keyAt(0), 'motion_control_1');
setFlag('hblaunchpad', 1);tickLaunchpad(200);tickLaunchpad(210);tickLaunchpad(220);
const controlStart = writes.length;
{
    const originalPage = page.ctl.pageIndex ?? page.ctl.pages.indexOf(page.ctl.page);
    const motif = await import('../dist/esm/renderer/hb-motif.js');
    const getter = globalThis.host_module_get_param;
    values.set('motif_lane','1');values.set('motif_recent_format','mr1');
    values.set('motif_row',[-1,...Array(40).fill(0)].join(','));
    motif.motifAction(page,'motif_edit');page.reload(true);
    const toolsPage=page.ctl.pages.findIndex(candidate=>candidate.keys?.includes('motif_recent'));
    assert(toolsPage>=0);page.goToPage(toolsPage);assert.equal(page.keyAt(6),'motif_recent');
    let reads=0;
    globalThis.host_module_get_param=key=>{
        if(key!=='capture_motif_0')return getter(key);
        reads++;return 'error:No recent phrase';
    };
    onMidiMessageExternal([176,110,127]);onMidiMessageExternal([176,110,127]);
    motif.motifAction(page,'motif_close');page.reload(true);
    page.goToPage(originalPage);onMidiMessageExternal([176,110,0]);
    assert.equal(reads,1,'a Tools press reads once and owns its release after leaving');
    globalThis.host_module_get_param=getter;
}
const afterMotifControls=writes.length;
{
    const finder = await import('../dist/esm/seq/scale-finding.js');
    const getParam = globalThis.host_module_get_param;
    let reads = 0;
    globalThis.host_module_get_param = key => {
        if (key !== 'capture_pitch_classes_0') return getParam(key);
        reads++;
        return '145'; // C E G
    };
    finder.setScaleFindingEnabled(true);
    finder.setFinderLayout('piano');
    onMidiMessageExternal([176,104,127]);
    onMidiMessageExternal([176,104,127]);
    assert.equal(finder.scaleFindingSnapshot().latchedNotes,145);
    finder.clearScaleEvidence();
    finder.setScaleFindingEnabled(false);
    onMidiMessageExternal([176,104,0]);
    assert.equal(reads,1);
    assert.equal(writes.length,afterMotifControls,'Finder gesture owns its release after leaving');
    globalThis.host_module_get_param = getParam;
}
onMidiMessageExternal([176,104,127]);
copyTap();page = schwungPageFor(0, 'midi_fx1');assert.equal(page.keyAt(0), 'approach_bank_1');
onMidiMessageExternal([176,104,0]);
assert(writes.slice(controlStart).some(([,key,value]) => key.endsWith('motion_gesture_1') && value.startsWith('Up,')), 'top release retains Perform 1 operation after changing to Perform 2');
assert(!writes.slice(controlStart).some(([,key,value]) => key.endsWith('approach_touch_1') && value.startsWith('Up')), 'release does not touch the new page');
const sharedStart = writes.length;
page.knobTouch(0,true);onMidiMessageExternal([176,104,127]);page.knobTouch(0,false);
assert.equal(writes.slice(sharedStart).filter(([,key,value]) => key.endsWith('approach_touch_1') && value === 'Down').length, 1);
assert(!writes.slice(sharedStart).some(([,key,value]) => key.endsWith('approach_touch_1') && value.startsWith('Up')));
onMidiMessageExternal([176,104,0]);
assert.equal(writes.slice(sharedStart).filter(([,key,value]) => key.endsWith('approach_touch_1') && value.startsWith('Up')).length, 1);
values.set('approach_latch_slots','0');
onMidiMessageExternal([144,8,127]);onMidiMessageExternal([176,104,127]);onMidiMessageExternal([176,104,0]);
assert.deepEqual(writes.at(-1).slice(1), ['midi_fx1:approach_control_1','LatchOn']);
values.set('approach_latch_slots','1');
onMidiMessageExternal([176,104,127]);onMidiMessageExternal([176,104,0]);
assert.deepEqual(writes.at(-1).slice(1), ['midi_fx1:approach_control_1','LatchOff']);
for(let time=300;time<600;time+=10)tickLaunchpad(time);
assert(sent.some(packets => packets.some((value,index) => index%4===0 && packets[index+1]===144 && packets[index+2]===8 && packets[index+3]===63)), 'topmost side modifier is illuminated');
onMidiMessageExternal([144,8,0]);
const lights = surfaceControlLights(page);assert.equal(lights.length,8);
unloadLaunchpad();
console.log('Launchpad controls: mode ownership, simultaneous Move touch, latch toggle and modifier LED pass');

setFlag('hblaunchpad', 2);tickLaunchpad(700);tickLaunchpad(710);tickLaunchpad(720);
const xStart = writes.length;
onMidiMessageExternal([176,89,127]);values.set('approach_latch_slots','0');
onMidiMessageExternal([176,91,127]);onMidiMessageExternal([176,91,0]);onMidiMessageExternal([176,89,0]);
assert(writes.slice(xStart).some(([,key,value])=>key.endsWith('approach_control_1')&&value==='LatchOn'));
onMidiMessageExternal([144,11,110]);onMidiMessageExternal([160,11,0]);
assert.deepEqual(midi.at(-1),[0,160,38,0], 'zero pressure is pressure, not a release');
globalThis.overtakeParked=true;tickLaunchpad(800);
assert.deepEqual(midi.at(-1),[0,128,38,0], 'parking releases live notes');
assert.deepEqual(claims.at(-1),[0,-1], 'parking releases channel ownership');
globalThis.overtakeParked=false;setFlag('hblaunchpad',0);unloadLaunchpad();
console.log('Launchpad X: top/side addresses, zero pressure and parked teardown pass');

const activePort=portFor(appState.activeTrack.index),previousGet=activePort.getParam;
let previewReads=0,missingPreview=false;
activePort.getParam=key=>{
    assert(!key.includes('surface_frame'),'never combine three expensive previews in one host callback');
    if(key.includes('surface_view')){previewReads++;return missingPreview?'':frame();}
    return previousGet(key);
};
setFlag('hblaunchpad',2);tickLaunchpad(1000);tickLaunchpad(1010);tickLaunchpad(1020);
assert.equal(previewReads,1,'only one external bank is read per polling slot');
const beforeNotes=previewReads;
onMidiMessageExternal([144,11,100]);onMidiMessageExternal([128,11,0]);
onMidiMessageExternal([144,81,100]);onMidiMessageExternal([128,81,0]);
assert.equal(previewReads,beforeNotes,'playing either bank does not synchronously refresh pad colors');
for(let now=1021;now<=1070;now++)tickLaunchpad(now);
assert.equal(previewReads,2,'the second bank waits for the next bounded polling slot');
const firstFrame=unpack(sent.at(-1));
assert.equal(firstFrame[6],3);
assert.equal((firstFrame.length-8)/5,80,'pads, eight operations, latch and seven actions paint in one RGB message');
const stagedStart=sent.length;
onMidiMessageExternal([176,89,127]);
for(let now=1071;now<=1120;now++)tickLaunchpad(now);
assert.equal(sent.length,stagedStart,'a full RGB frame drains before another LED frame is queued');
onMidiMessageExternal([176,89,0]);
const addresses=Array.from({length:(firstFrame.length-8)/5},(_,index)=>firstFrame[8+index*5]);
assert(addresses.some(address=>address>=11&&address<=48)&&addresses.some(address=>address>=51&&address<=88),
    'the first complete frame updates both halves together after separate reads');
missingPreview=true;
const beforeMiss=writes.length;
for(let now=1120;now<=1420;now+=50)tickLaunchpad(now);
assert.equal(writes.slice(beforeMiss).filter(([,key])=>key.includes('surface_preview')||key.endsWith('surface_enabled')).length,0,
    'missed reads do not resend geometry and enable writes');
let failedSends=0;
globalThis.move_midi_external_send=()=>{failedSends++;return false;};
onMidiMessageExternal([176,89,127]);
for(let now=1421;now<=1520;now++)tickLaunchpad(now);
assert(failedSends>0&&failedSends<=4,'a full LED queue retries at most 40 times per second');
globalThis.move_midi_external_send=packets=>{sent.push([...packets]);return true;};
activePort.getParam=previousGet;setFlag('hblaunchpad',0);unloadLaunchpad();
console.log('Launchpad load: bounded native reads, input independent of preview, and USB backpressure pass');

// Mini MK3 reuses the actual surface pipeline, with its own wire identity.
selectTrack(0);keyboardState.layout=0;
const miniStart=sent.length;
setFlag('hblaunchpad',3);tickLaunchpad(1600);tickLaunchpad(1610);tickLaunchpad(1660);
assert.deepEqual(unpack(sent[miniStart]),[240,0,32,41,2,13,14,1,247], 'Mini enters Programmer mode with product ID 0D');
assert.equal(sent.length-miniStart,2,'Mini initialization has no X pressure-configuration command');
const miniFrame=unpack(sent.at(-1));
assert.deepEqual(miniFrame.slice(0,7),[240,0,32,41,2,13,3]);
assert.equal((miniFrame.length-8)/5,80,'Mini paints the same full grid, top operations and right actions');
const miniAddresses=Array.from({length:80},(_,index)=>miniFrame[8+index*5]);
assert.deepEqual([...miniAddresses].sort((a,b)=>a-b),
    [...Array.from({length:64},(_,index)=>(Math.floor(index/8)+1)*10+index%8+1),
        19,29,39,49,59,69,79,89,91,92,93,94,95,96,97,98].sort((a,b)=>a-b));
values.set('approach_latch_slots','0');
const miniControls=writes.length;
onMidiMessageExternal([176,89,127]);onMidiMessageExternal([176,91,127]);onMidiMessageExternal([176,91,0]);
assert(writes.slice(miniControls).some(([,key,value])=>key.endsWith('approach_control_1')&&value==='LatchOn'));
const miniDrainStart=sent.length;
for(let now=1661;now<=1710;now++)tickLaunchpad(now);
assert.equal(sent.length,miniDrainStart,'Mini keeps X full-frame USB drain headroom');
onMidiMessageExternal([176,89,0]);
const sideLoopBefore=seqState.loopMode;
onMidiMessageExternal([176,59,127]);onMidiMessageExternal([176,59,0]);
assert.equal(seqState.loopMode,sideLoopBefore,
    'Mini right Loop routes through Move mode actions, without global bar-editor latching');
const miniNotes=midi.length;
onMidiMessageExternal([144,11,127]);onMidiMessageExternal([144,11,127]);
selectTrack(3);onMidiMessageExternal([144,11,0]);
assert.deepEqual(midi.slice(miniNotes),[[0,144,38,127],[0,128,38,0],[0,144,38,127],[0,128,38,0]],
    'Mini repeats retrigger and velocity-zero release retains the original track');
selectTrack(0);onMidiMessageExternal([144,11,127]);onMidiMessageExternal([176,91,127]);
const miniSwitch=midi.length,miniRelease=writes.length,miniModeMessages=sent.length;
setFlag('hblaunchpad',2);tickLaunchpad(1800);tickLaunchpad(1810);
assert.deepEqual(midi.slice(miniSwitch),[[0,128,38,0]],'switching Mini to X releases Mini notes');
assert(writes.slice(miniRelease).some(([,key,value])=>key.endsWith('approach_touch_1')&&value==='Cancel'),
    'profile switching cancels the held Mini operation');
assert.deepEqual(sent.slice(miniModeMessages).map(unpack),[
    [240,0,32,41,2,13,14,0,247],
    [240,0,32,41,2,12,14,1,247],
    [240,0,32,41,2,12,11,0,1,247],
], 'Mini returns to Live before X enters Programmer mode and configures pressure');
setFlag('hblaunchpad',3);tickLaunchpad(1900);
globalThis.overtakeParked=true;tickLaunchpad(1910);
assert.deepEqual(unpack(sent.at(-1)),[240,0,32,41,2,13,14,0,247],'parking returns Mini to Live mode');
assert.deepEqual(claims.at(-1),[0,-1]);
globalThis.overtakeParked=false;setFlag('hblaunchpad',0);unloadLaunchpad();
console.log('Launchpad Mini MK3: mode setup, RGB addressing/backpressure, shared controls, repeats, track ownership and teardown pass');

// Field XY reuses the Launchpad programmer input and existing Field output
// owners. Modifier + second-to-last top key toggles XY; rightmost top + the
// modifier still clears all Field channels exactly as before.
const fieldXY=await import('../dist/esm/seq/field-play.js');
const outputXY=await import('../dist/esm/seq/field-outputs.js');
selectTrack(0);seqState.sessionMode=false;seqState.loopMode=false;appState.shiftHeld=false;
fieldXY.setFieldEnabled(true);
outputXY.outputSnapshot('fo2,1,0,0,'+Array.from({length:16},()=>[5000,3500,1]).flat().join(',')+',0,0,0,0');
setFlag('hblaunchpad',2);tickLaunchpad(1920);tickLaunchpad(1930);tickLaunchpad(1940);
assert(!fieldXY.fieldXYActive());
onMidiMessageExternal([176,89,127]);onMidiMessageExternal([176,97,127]);onMidiMessageExternal([176,97,0]);onMidiMessageExternal([176,89,0]);
assert(fieldXY.fieldXYActive(),'X modifier + seventh top key switches XY');
const xyLights=sent.length;
for(let now=2010;now<=2500;now+=25)tickLaunchpad(now);
assert(sent.length>xyLights,'XY layout repaints when the existing USB/LED queue is ready');
const transmitted=()=>outputXY.outputFrame().split(',').slice(1).map(Number);
const musicalBefore=midi.length;
onMidiMessageExternal([144,11,100]);onMidiMessageExternal([144,88,100]);
assert.deepEqual(transmitted().slice(0,2),[0,0],'first LPX pad X / second pad Y');
assert.equal(midi.length,musicalBefore,'pad XY positions must never trigger a synth note');
onMidiMessageExternal([160,88,40]);assert.equal(transmitted()[1],0,'first Z packet anchors the Y position');
onMidiMessageExternal([160,88,127]);assert(transmitted()[1]>0,'LPX pressure refines Y');
onMidiMessageExternal([128,88,0]);
assert.equal(transmitted()[1],10000,'second Y release restores first finger vertical coordinate');
onMidiMessageExternal([128,11,0]);
assert.equal(transmitted()[0],-1);assert.equal(transmitted()[1],-1);
onMidiMessageExternal([176,89,127]);onMidiMessageExternal([176,97,127]);onMidiMessageExternal([176,97,0]);onMidiMessageExternal([176,89,0]);
assert(!fieldXY.fieldXYActive(),'same modifier gesture returns to preserved output strips');
fieldXY.setFieldEnabled(false);setFlag('hblaunchpad',0);unloadLaunchpad();
console.log('Launchpad Field XY: native pad routing, pressure, global output owner, top toggle, LED repaint, no note triggers and release pass');


// Existing host APIs only: a burst has one engine write for sound plus recording.
const { flushLaunchpadInput } = await import('../dist/esm/surfaces/launchpad.js');
const nativeWrites=[];
let acknowledge=true;
globalThis.host_module_set_param_blocking=(key,value,timeout)=>{nativeWrites.push([key,value,timeout]);return acknowledge;};
selectTrack(5);keyboardState.layout=3;keyboardState.scale=0;keyboardState.rootPc=0;
portFor(5).getParam=key=>key.includes('surface_view')?frame():'';
setFlag('hblaunchpad',2);tickLaunchpad(2000);tickLaunchpad(2010);tickLaunchpad(2020);
const beforeBurst=nativeWrites.length, beforeLegacy=midi.length;
onMidiMessageExternal([144,11,90]);onMidiMessageExternal([160,11,30]);onMidiMessageExternal([160,11,70]);
onMidiMessageExternal([128,11,0]);
assert.equal(nativeWrites.length,beforeBurst,'input callbacks do not block once per note or pressure report');
assert.equal(midi.length,beforeLegacy,'batched notes have no duplicate legacy send');
assert(flushLaunchpadInput());
const batch=nativeWrites.at(-1);
assert.equal(batch[0],'surface_events');
assert.deepEqual(batch[1].split(';').map(event=>Number(event.split(',')[2])),[144,160,128]);
assert.equal(Number(batch[1].split(';')[1].split(',')[5]),70,'pressure coalesces without crossing a note edge');
assert.equal(batch[2],8,'input waits have a short bound');
acknowledge=false;
onMidiMessageExternal([144,11,100]);assert.equal(flushLaunchpadInput(),false);
const retried=nativeWrites.at(-1)[1];acknowledge=true;assert(flushLaunchpadInput());
assert.equal(nativeWrites.at(-1)[1],retried,'retry serials are stable for DSP duplicate suppression');
const beforePriority=nativeWrites.length;
onMidiMessageExternal([128,11,0]);tickLaunchpad(2070);
assert.equal(nativeWrites[beforePriority][0],'surface_events','pending notes precede frame polling');
unloadLaunchpad();assert.equal(nativeWrites.at(-1)[0],'surface_release');
console.log('Launchpad batches: existing host API, ordered note edges, coalesced pressure, bounded waits, retry identity and teardown pass');

setFlag('hblaunchpad',3);tickLaunchpad(2200);tickLaunchpad(2210);
const miniNativeStart=nativeWrites.length;
onMidiMessageExternal([144,11,127]);onMidiMessageExternal([144,11,127]);
selectTrack(6);onMidiMessageExternal([144,11,0]);
acknowledge=false;assert.equal(flushLaunchpadInput(),false);
const miniRetry=nativeWrites.at(-1)[1];acknowledge=true;assert(flushLaunchpadInput());
assert.equal(nativeWrites.at(-1)[1],miniRetry,'Mini retry preserves the engine deduplication serial');
assert.deepEqual(miniRetry.split(';').map(event=>event.split(',').slice(1,4).map(Number)),
    [[5,144,11],[5,144,11],[5,128,11]],'Mini uses shared DSP repeat and onset ownership, including zero-velocity release');
assert.equal(nativeWrites.length-miniNativeStart,2,'Mini adds no per-note blocking host writes');
unloadLaunchpad();assert.equal(nativeWrites.at(-1)[0],'surface_release');
selectTrack(5);
console.log('Launchpad Mini MK3 batches: owner track, retry identity and source-local teardown pass');

// The first press can precede the first display poll. Verify actual pitch
// and ownership as well as the absence of parameter traffic in the callback.
{
    const savedNow = Date.now;
    const lookups = [];
    let clock = 10000, response = frame();
    Date.now = () => clock;
    const ports = [5,6].map(portFor);
    const getters = ports.map(port => port.getParam);
    for (const port of ports) port.getParam = key => {
        lookups.push(key);
        if (!key.includes('surface_view')) return '';
        clock += 11; // A slow preview should never delay an ordinary press.
        return response;
    };
    for (const profile of [1,2,3]) {
        const key = launchpadNote(profile,0), upper = launchpadNote(profile,32);
        const approach = launchpadNote(profile,8), upperApproach = launchpadNote(profile,40);
        const tap = note => { onMidiMessageExternal([144,note,97]); onMidiMessageExternal([128,note,0]); };
        const drain = () => {
            const start = nativeWrites.length;
            assert(flushLaunchpadInput());
            return nativeWrites.slice(start).filter(([name]) => name === 'surface_events')
                .flatMap(([,batch]) => batch.split(';').map(row => row.split(',').slice(1,8).map(Number)));
        };
        const ordinary = (note, track, pitch) => {
            const before = [clock,lookups.length,writes.length,nativeWrites.length];
            tap(note);
            assert.deepEqual([clock,lookups.length,writes.length,nativeWrites.length],before,
                'no preview, metadata or engine writes inside an ordinary pad callback');
            assert.deepEqual(drain(),[[track,144,note,pitch,97,0,-1],[track,128,note,pitch,0,0,-1]]);
        };
        selectTrack(5); keyboardState.layout=3; keyboardState.rootPc=0;
        setFlag('hblaunchpad',profile); tickLaunchpad(clock);
        ordinary(key,5,48);
        selectTrack(6); ordinary(upper,6,60);
        keyboardState.rootPc=2; ordinary(key,6,50);
        keyboardState.rootPc=0; keyboardState.layout=1; ordinary(launchpadNote(profile,16),6,48);
        keyboardState.layout=3; ordinary(key,6,48);
        response=frame(); lookups.length=0;
        tap(approach); tap(upperApproach);
        assert.deepEqual(lookups,['midi_fx1:surface_view0'],'one capability read serves both banks without loading an editor');
        assert.deepEqual(drain().filter(event=>event[1]===144),[[6,144,approach,80,97,-32,0],[6,144,upperApproach,92,97,-32,0]]);
        response=frame().replace('piano1,1','piano1,0');
        selectTrack(5); tap(upperApproach);
        assert.deepEqual(drain(),[],'a new track cannot inherit approach permission');
        response=''; selectTrack(6); lookups.length=0;
        tap(approach); tap(approach);
        assert.deepEqual(drain(),[],'a missing preview must not record an unconfirmed approach');
        assert.equal(lookups.length,1,'repeats cannot force a retry loop');
        ordinary(key,6,48);
        response=frame();
        for (let step=0;step<5;step++) tickLaunchpad(clock+=60);
        tap(approach); assert.equal(drain().length,2,'normal UI polling recovers after the miss');
        response=frame().replace('piano1,1','piano1,0');
        tickLaunchpad(clock+=60);
        tap(approach); tap(upperApproach);
        assert.deepEqual(drain(),[],'the latest permission applies before both LED halves update');
        unloadLaunchpad();
    }
    Date.now = savedNow;
    ports.forEach((port,index) => { port.getParam=getters[index]; });
    selectTrack(5);
}
console.log('Launchpad first presses: local mapping, track and layout changes, approach permission and retry pass');

// Lifecycle cancellation must outrank a busy shared transport's stale note retries.
const { surfaceInput } = await import('../dist/esm/surfaces/input.js');
for (const profile of [1,2,3]) for (const transition of ['off','park','profile']) {
    selectTrack(0);keyboardState.layout=0;
    const started=2300+profile*100;
    setFlag('hblaunchpad',profile);
    tickLaunchpad(started);tickLaunchpad(started+10);tickLaunchpad(started+20);
    const pad=profile===1?112:11,top=profile===1?104:91;
    onMidiMessageExternal([176,top,127]);
    onMidiMessageExternal([144,pad,100]);
    // Another controller must survive Launchpad cancellation, with its retry identity.
    surfaceInput.enqueue(1,{track:2,status:144,note:60,pitch:60,value:90,shift:0,row:-1,full:0});
    acknowledge=false;assert.equal(flushLaunchpadInput(),false);
    const otherEvent=nativeWrites.at(-1)[1].split(';').find(event=>Number(event.split(',')[3])===188);
    const commandsBefore=nativeWrites.length,controlsBefore=writes.length,claimsBefore=claims.length;
    if(transition==='park')globalThis.overtakeParked=true;
    else setFlag('hblaunchpad',transition==='off'?0:profile===2?3:2);
    onMidiMessageExternal([176,top+1,127]);
    assert.equal(writes.length,controlsBefore,'the old profile cannot start another operation before its next lifecycle tick');
    tickLaunchpad(started+30);
    const cancellation=nativeWrites.slice(commandsBefore).filter(([key])=>key.startsWith('surface_'));
    assert.equal(cancellation[0][0],'surface_release_source',`${profile}/${transition}: cancellation precedes any stale retry`);
    assert.equal(cancellation[0][1].split(',')[0],'0');
    assert.equal(cancellation.length,1,'one bounded shared transport attempt per tick, including profile changes');
    assert(claims.slice(claimsBefore).some(([channel,output])=>channel===0&&output===-1),'busy input cannot retain the old channel claim');
    assert(writes.slice(controlsBefore).some(([,key,value])=>key.endsWith('approach_touch_1')&&value==='Cancel'),
        'busy input cannot retain the held operation');
    const fence=nativeWrites.at(-1)[1];tickLaunchpad(started+40);
    assert.equal(nativeWrites.at(-1)[1],fence,'retry retains the cancellation fence identity');
    acknowledge=true;tickLaunchpad(started+50);
    const recovered=nativeWrites.slice(commandsBefore).filter(([key])=>key==='surface_events');
    assert.deepEqual(recovered.map(([,value])=>value),[otherEvent],'only the other controller replays after recovery');
    globalThis.overtakeParked=false;setFlag('hblaunchpad',0);unloadLaunchpad();
    surfaceInput.release(1);flushLaunchpadInput();
}
// An accepted first batch also reports incomplete while more than 32 events remain.
selectTrack(0);setFlag('hblaunchpad',3);tickLaunchpad(2800);tickLaunchpad(2810);
for(let repeat=0;repeat<64;repeat++)onMidiMessageExternal([144,11,100]);
const backlogStart=nativeWrites.length;
setFlag('hblaunchpad',0);tickLaunchpad(2820);
assert(!nativeWrites.slice(backlogStart).some(([key])=>key==='surface_events'),
    'disabling a surface discards its unattempted backlog instead of draining old onsets in batches');
assert.equal(nativeWrites.at(-1)[0],'surface_release_source');

// The optional-host-API fallback must release too, even when another source stalls.
setFlag('hblaunchpad',3);tickLaunchpad(2830);tickLaunchpad(2840);
const blockingInput=globalThis.host_module_set_param_blocking;
delete globalThis.host_module_set_param_blocking;
onMidiMessageExternal([144,11,100]);
assert.deepEqual(midi.at(-1),[0,144,38,100]);
globalThis.host_module_set_param_blocking=blockingInput;
surfaceInput.enqueue(1,{track:2,status:144,note:61,pitch:61,value:90,shift:0,row:-1,full:0});
acknowledge=false;globalThis.overtakeParked=true;tickLaunchpad(2850);
assert.deepEqual(midi.at(-1),[0,128,38,0],'a busy engine cannot delay direct-route note cleanup');
acknowledge=true;tickLaunchpad(2860);
globalThis.overtakeParked=false;setFlag('hblaunchpad',0);surfaceInput.release(1);flushLaunchpadInput();
selectTrack(5);
console.log('Launchpad lifecycle: all profiles cancel before busy retries, release controls/claims, keep fence identity and preserve other surfaces');

// A native queue overflow cancels engine events, but cannot silence direct host notes.
for (const profile of [1,2,3]) for (const count of [256,257]) {
    const directPad=launchpadNote(profile,0), nativePad=launchpadNote(profile,1);
    selectTrack(0);setFlag('hblaunchpad',profile);
    tickLaunchpad(2870);tickLaunchpad(2880);tickLaunchpad(2890);
    const start=midi.length;
    onMidiMessageExternal([144,directPad,87]);
    selectTrack(5);acknowledge=false;
    for (let index=0;index<count;index++) {
        onMidiMessageExternal(index%2===0 ? [144,nativePad,96] : [128,nativePad,0]);
    }
    assert.equal(flushLaunchpadInput(),false);
    assert.equal(nativeWrites.at(-1)[0],count===256?'surface_events':'surface_release_source');
    onMidiMessageExternal([160,directPad,34]);
    onMidiMessageExternal([128,directPad,0]);
    onMidiMessageExternal([144,directPad,0]);
    assert.deepEqual(midi.slice(start),[[0,144,38,87],[0,160,38,34],[0,128,38,0]],
        `profile ${profile}, ${count} events: direct pressure and a single release reach the original track`);
    acknowledge=true;
    if (count===257) {
        onMidiMessageExternal([128,nativePad,0]);
        assert(flushLaunchpadInput());
        assert.equal(nativeWrites.at(-1)[0],'surface_release_source','the failed onset cannot leave a native owner');
    }
    setFlag('hblaunchpad',0);unloadLaunchpad();
}
console.log('Launchpad overflow: direct host notes retain their original owners across native cancellation');

// A held note or top operation keeps its owner through the real mode selector.
{
    const buttons=await import('../dist/esm/seq/router-buttons.js');
    const grid=await import('../dist/esm/seq/grid.js');
    const performance=await import('../dist/esm/renderer/hb-performance.js');
    const {seqCmdFlush}=await import('../dist/esm/seq/engine.js');
    const cc=(key,value)=>globalThis.onMidiMessageInternal([176,key,value]);
    const press=key=>{cc(key,127);cc(key,0);};
    function choose(mode){
        press(50);assert(buttons.inputModeSelectorOpen());
        cc(14,(128+mode-buttons.inputModeSelectorChoice())%128);press(MoveMainButton);
        assert.equal(buttons.sessionPlayMode(),mode);
    }
    function eventsSince(start){
        assert(flushLaunchpadInput());
        return nativeWrites.slice(start).filter(([key])=>key==='surface_events')
            .flatMap(([,batch])=>batch.split(';').map(event=>event.split(',').slice(1,6).map(Number)));
    }
    function commandsSince(start){
        seqCmdFlush();
        return nativeWrites.slice(start).filter(([key])=>key==='cmd').flatMap(([,commands])=>commands.split(';'));
    }
    const openProfile=model=>{
        setFlag('hblaunchpad',model);
        tickLaunchpad(2900);tickLaunchpad(2910);tickLaunchpad(2920);
    };
    for(const model of [1,2,3]){
        const pad=launchpadNote(model,0),top=model===1?104:91;
        selectTrack(0);keyboardState.layout=0;
        performance.setHbPerformanceMode(1);performance.openHbPlayPanel(1);
        openProfile(model);
        const start=writes.length,beforeMidi=midi.length;
        onMidiMessageExternal([176,top,127]);
        onMidiMessageExternal([144,pad,120]);
        choose(4);
        const lane=grid.gridWindow('launchpad').lane;
        onMidiMessageExternal([176,top,127]);
        assert.equal(grid.gridWindow('launchpad').lane,lane,'a duplicate press cannot navigate Grid');
        onMidiMessageExternal([176,top,0]);
        assert(writes.slice(start).some(([,key,value])=>key.endsWith('motion_gesture_1')&&value.startsWith('Up,')),
            'Grid returns an operation release to the original page');
        onMidiMessageExternal([160,pad,0]);onMidiMessageExternal([144,pad,0]);
        assert.deepEqual(midi.slice(beforeMidi),[[0,144,38,120],[0,160,38,0],[0,128,38,0]]);
        choose(1);
        selectTrack(5);keyboardState.layout=3;
        const before=nativeWrites.length;
        onMidiMessageExternal([144,pad,96]);assert(flushLaunchpadInput());
        selectTrack(6);choose(4);
        onMidiMessageExternal([160,pad,77]);onMidiMessageExternal([128,pad,0]);
        choose(1);onMidiMessageExternal([160,pad,94]);
        assert.deepEqual(eventsSince(before),[[5,144,pad,48,96],[5,160,pad,48,77],[5,128,pad,48,0]],
            'Grid retains the original native track and pitch until release');
        assert(!commandsSince(before).some(command=>command.startsWith('gtog ')));
        unloadLaunchpad();
    }
    selectTrack(5);openProfile(2);
    const beforeSwitch=nativeWrites.length;
    onMidiMessageExternal([144,11,88]);
    selectTrack(0);onMidiMessageExternal([144,11,80]);onMidiMessageExternal([144,11,0]);
    assert.deepEqual(eventsSince(beforeSwitch),[[5,144,11,48,88],[5,128,11,48,0]],'switching to a direct MIDI track retires the prior native note');
    assert.deepEqual(midi.slice(-2),[[0,144,48,80],[0,128,48,0]]);
    selectTrack(5);
    const takeover=nativeWrites.length;
    onMidiMessageExternal([144,11,96]);choose(4);
    onMidiMessageExternal([144,11,101]);onMidiMessageExternal([128,11,0]);
    assert.deepEqual(eventsSince(takeover),[[5,144,11,48,96],[5,128,11,48,0]],'a fresh Grid onset retires a missed note-off');
    assert.equal(commandsSince(takeover).filter(command=>command.startsWith('gtog ')).length,1);
    const beforeCancel=nativeWrites.length;
    grid.gridPad('move',1,true,98);
    onMidiMessageExternal([144,11,100]);unloadLaunchpad();openProfile(2);
    onMidiMessageExternal([128,11,0]);
    assert(!commandsSince(beforeCancel).some(command=>command.startsWith('gtog ')),'unloading cancels pending edits');
    grid.gridPad('move',1,false,0);
    assert.equal(commandsSince(beforeCancel).filter(command=>command.startsWith('gtog ')).length,1,'Move keeps its pending edit');
    const suspended=nativeWrites.length;
    onMidiMessageExternal([144,11,95]);choose(0);onMidiMessageExternal([128,11,0]);
    choose(4);onMidiMessageExternal([128,11,0]);choose(1);
    assert(!commandsSince(suspended).some(command=>command.startsWith('gtog ')),'Clips cannot leave a pending Grid toggle');
    const cloud=await import('../dist/esm/seq/cloud-surface.js');
    const generator=await import('../dist/esm/seq/comp-generator.js');
    generator.generatorTarget(2,1);
    assert(generator.generatorWrite('cg_source_style','Cloud',2));
    const beforeCloud=nativeWrites.length;
    onMidiMessageExternal([144,11,93]);cloud.setCloudSurface(true);assert(cloud.cloudSurfaceActive());
    onMidiMessageExternal([144,88,72]);onMidiMessageExternal([160,11,63]);onMidiMessageExternal([144,11,0]);
    cloud.setCloudSurface(false);onMidiMessageExternal([160,88,55]);onMidiMessageExternal([128,88,0]);
    assert.deepEqual(eventsSince(beforeCloud),[[5,144,11,48,93],[5,160,11,48,63],[5,128,11,48,0]]);
    assert(commandsSince(beforeCloud).includes('gcloud 2 95 127 127 0'),'leaving Cloud closes only its own contact');
    const beforeField=nativeWrites.length;
    onMidiMessageExternal([144,11,85]);assert(flushLaunchpadInput());
    choose(5);onMidiMessageExternal([128,11,0]);onMidiMessageExternal([144,88,88]);
    choose(1);onMidiMessageExternal([128,88,0]);onMidiMessageExternal([160,11,50]);
    assert(nativeWrites.slice(beforeField).some(([key])=>key==='surface_release_source'),'Field explicitly cancels prior notes');
    assert.deepEqual(eventsSince(beforeField),[[5,144,11,48,85]],'Field releases cannot start keyboard notes');
    unloadLaunchpad();setFlag('hblaunchpad',0);keyboardState.layout=0;
}
console.log('Launchpad mode changes preserve notes, pressure and top operations and cancel stale edits');

// The external renderer holds pulse peaks, including nested/error restoration.
const { withSteadyHarmonyLights, harmonyPulse } = await import('../dist/esm/keyboard/harmony-pads.js');
assert.equal(harmonyPulse(0.5,0),0);
withSteadyHarmonyLights(() => {
    for (const shape of [0,1,2,3]) for (const phase of [0,0.25,0.5,0.75]) assert.equal(harmonyPulse(phase,shape),1);
    assert.equal(withSteadyHarmonyLights(() => harmonyPulse(0.5,0)),1);
});
assert.throws(() => withSteadyHarmonyLights(() => { throw new Error('paint'); }));
assert.equal(harmonyPulse(0.5,0),0,'Move keeps its pulse behavior after external painting');
console.log('Launchpad steady lights: all pulse shapes hold their peak and Move animation is restored');

// Run the real surface and diagnostic controller with deterministic engine polls.
const { launchpadPreviewReady, launchpadPreviewFrozen } = await import('../dist/esm/surfaces/launchpad.js');
const { previewTest, clickPreviewTest, tickPreviewTest, cancelPreviewTest, previewTestLines } = await import('../dist/esm/seq/preview-test.js');
const { renderCpuView } = await import('../dist/esm/renderer/cpu-view.js');
const { buildCpuPageVM } = await import('../dist/esm/seq/cpu-page-vm.js');
const { openCpuPage, clearCpuPage } = await import('../dist/esm/seq/cpu-page.js');
const { onMidiMessageInternal } = globalThis;
setFlag('hblaunchpad',2);tickLaunchpad(3000);tickLaunchpad(3010);tickLaunchpad(3020);tickLaunchpad(3070);
assert(launchpadPreviewReady());
engine.status.play=1;seqState.playing=true;openCpuPage();
const clickJog=()=>{onMidiMessageInternal([176,MoveMainButton,127]);onMidiMessageInternal([176,MoveMainButton,0]);};
appState.shiftHeld=true;clickJog();appState.shiftHeld=false;assert.equal(previewTest.stage,'intro','real jog click opens guided instructions');
clickPreviewTest(4000,true);assert.equal(previewTest.stage,'settle');
const sampleAudio=(enabled,peak)=>[enabled,6900,0,1,peak,2902,204,50,229,305,184,0,890,0,0,0,0,0,0,0,4,176,6899,7,9000,8100,900,400,123].join(',');
const sampleRequests=(enabled,read,key='surface_view0')=>`${enabled},1452,2,${read},ch3:midi_fx1:${key},634,surface_events,302,midi`;
const poll=(now,enabled,peak,read,key)=>{
    engine.status.aprof=sampleAudio(enabled,peak);engine.status.rprof=sampleRequests(enabled,read,key);
    // statusSeq advances only through the production status parser.
    for(let repeat=0;repeat<8;repeat++)seqEngineTick();
    tickPreviewTest(now);
};
poll(5000,0,9999,9999);assert.equal(previewTest.stage,'arming');
tickPreviewTest(5010);assert.equal(previewTest.stage,'arming','stale status cannot acknowledge a reset');
poll(5020,1,1866,1450);assert.equal(previewTest.stage,'run');
for(let now=6020;now<=25020;now+=1000)poll(now,1,1866,1450);
assert.equal(previewTest.stage,'stop');
tickPreviewTest(25030);assert.equal(previewTest.captures.length,0,'capture waits for an OFF acknowledgement');
poll(25040,0,1900,1460);assert.equal(previewTest.pass,1);
assert.equal(previewTest.captures[0].audio[4],1900,'final acknowledged sample supersedes the last running UI sample');
assert.equal(launchpadPreviewFrozen(),false,'B gate waits until timing is enabled');
poll(26040,0,1900,1460);assert.equal(previewTest.stage,'arming');
assert.equal(launchpadPreviewFrozen(),false,'arming preserves the previous workload');
poll(26060,1,1000,100,'status');
assert(launchpadPreviewFrozen());
const readsBeforeFreeze=previewReads,packetsBeforeFreeze=sent.length,eventsBeforeFreeze=nativeWrites.length;
const diagnosticPort=portFor(appState.activeTrack.index),diagnosticGet=diagnosticPort.getParam;
let movePreviewReads=0;
diagnosticPort.getParam=key=>{
    if(key.includes('surface_view'))previewReads++;
    if(key.endsWith(':pad_view')||key.endsWith(':pad_render')){movePreviewReads++;return frame();}
    return diagnosticGet(key);
};
const {refreshHarmonyPads,isMovePreviewFrozen,pianoApproachTarget}=await import('../dist/esm/keyboard/harmony-pads.js');
onMidiMessageExternal([144,11,99]);onMidiMessageExternal([160,11,45]);
for(let now=25050;now<25200;now+=10)tickLaunchpad(now);
assert.equal(previewReads,readsBeforeFreeze,'frozen pass performs no external preview reads');
assert.equal(sent.length,packetsBeforeFreeze,'frozen pass queues no LED frames');
assert(nativeWrites.slice(eventsBeforeFreeze).some(([key,value])=>key==='surface_events'&&value.includes(',144,')),
    'frozen pass still flushes note on and pressure');
onMidiMessageExternal([128,11,0]);tickLaunchpad(25200);
assert(nativeWrites.at(-1)[1].includes(',128,'),'releases remain live during the frozen pass');
keyboardState.rootPc=2;tickLaunchpad(25210);tickPreviewTest(26070);
assert.equal(previewTest.stage,'run','recorded key changes do not abort the test');
onMidiMessageExternal([144,21,90]);onMidiMessageExternal([128,21,0]);tickLaunchpad(25220);
assert(nativeWrites.at(-1)[1].includes(',144,'),'approach pads retain their capability during frozen key changes');
assert.equal(previewReads,readsBeforeFreeze,'key changes do not sneak preview reads into the frozen pass');
keyboardState.rootPc=0;tickLaunchpad(25230);
for(let now=27060;now<=46060;now+=1000)poll(now,1,1000,100,'status');
refreshHarmonyPads(appState.activeTrack.index,46060);
assert(movePreviewReads>0,'B retains Move preview reads');
const moveApproachBefore=pianoApproachTarget(appState.activeTrack.index,8);
poll(46080,0,1100,150,'status');
assert.equal(previewTest.pass,2);
assert.equal(isMovePreviewFrozen(),false,'C transition is not discarded before meter reset');
poll(47080,0,1100,150,'status');poll(47100,1,900,60,'status');
assert(isMovePreviewFrozen());assert(launchpadPreviewFrozen());
const readsBeforeBoth=movePreviewReads,surfaceReadsBeforeBoth=previewReads,writesBeforeBoth=writes.length;
refreshHarmonyPads(appState.activeTrack.index,46100);tickLaunchpad(46100);
refreshHarmonyPads(appState.activeTrack.index,46500);tickLaunchpad(46500);
assert.equal(movePreviewReads,readsBeforeBoth,'C suppresses pad_view and pad_render, including fallback reads');
assert.equal(previewReads,surfaceReadsBeforeBoth,'C keeps external preview reads frozen');
assert.equal(writes.length,writesBeforeBoth,'C does not write preview geometry or trail settings');
assert.equal(pianoApproachTarget(appState.activeTrack.index,8),moveApproachBefore,'C retains Move input capability');
onMidiMessageExternal([144,11,99]);onMidiMessageExternal([128,11,0]);tickLaunchpad(46510);
assert(nativeWrites.at(-1)[1].includes(',128,'),'C keeps input and release batches live');
for(let now=48100;now<=67100;now+=1000)poll(now,1,900,60,'status');
poll(67120,0,950,65,'status');
assert.equal(previewTest.stage,'results');assert.equal(launchpadPreviewFrozen(),false);
assert.equal(isMovePreviewFrozen(),false);
assert.equal(previewTest.captures.length,3);
assert.equal(previewTest.captures[0].audio[4],1900,'A is retained independently of B');
assert.equal(previewTest.captures[1].audio[4],1100);
assert.equal(previewTest.captures[2].audio[4],950);
assert.deepEqual(previewTest.captures[2].audio.slice(22),[6899,7,9000,8100,900,400,123],'cadence fields survive the real status parser and capture');
const resultsBeforeRefresh=JSON.stringify(previewTest.captures);
tickLaunchpad(67150);tickLaunchpad(67200);refreshHarmonyPads(appState.activeTrack.index,67200);
assert(previewReads>readsBeforeFreeze,'preview polling resumes automatically after the test');
assert(movePreviewReads>readsBeforeBoth,'Move preview refresh resumes immediately on restoration');
poll(67220,0,9999,9999);assert.equal(JSON.stringify(previewTest.captures),resultsBeforeRefresh,'photographs remain stable');
const pixels=new Uint8Array(128*64),screens=[];let overflow=false;
globalThis.clear_screen=()=>pixels.fill(0);
globalThis.fill_rect=(x,y,width,height,value)=>{
    if(x<0||y<0||x+width>128||y+height>64)overflow=true;
    for(let row=Math.max(0,y);row<Math.min(64,y+height);row++)
        for(let column=Math.max(0,x);column<Math.min(128,x+width);column++)pixels[row*128+column]=Number(!!value);
};
for(let photo=0;photo<5;photo++){
    assert.equal(previewTest.photo,photo);renderCpuView(buildCpuPageVM());screens.push(pixels.slice());clickJog();
}
assert.equal(overflow,false,'all result pages fit the physical display');
assert.notDeepEqual(screens[0],screens[1]);assert.notDeepEqual(screens[1],screens[2]);
const runningScreens=[];
const savedDisplayState={stage:previewTest.stage,pass:previewTest.pass,remaining:previewTest.remaining};
previewTest.remaining=20;
for(let pass=0;pass<3;pass++){
    for(const stage of ['settle','arming','run','stop']){
        previewTest.pass=pass;previewTest.stage=stage;renderCpuView(buildCpuPageVM());
        if(stage==='run')runningScreens.push(pixels.slice());
    }
}
Object.assign(previewTest,savedDisplayState);
assert.equal(overflow,false,'large phase labels and countdown fit every running and transition screen');
assert.notDeepEqual(runningScreens[0],runningScreens[1]);assert.notDeepEqual(runningScreens[1],runningScreens[2]);
if(process.env.HB_TEST_PREVIEW){
    const {PNG}=await import('pngjs');const {writeFileSync}=await import('node:fs');
    const preview=new PNG({width:128,height:64*5});
    screens.forEach((screen,page)=>screen.forEach((value,index)=>preview.data.set(value?[212,208,200,255]:[0,0,0,255],(page*128*64+index)*4)));
    writeFileSync(process.env.HB_TEST_PREVIEW,PNG.sync.write(preview));
    const runningPreview=new PNG({width:128,height:64*3});
    runningScreens.forEach((screen,page)=>screen.forEach((value,index)=>runningPreview.data.set(value?[212,208,200,255]:[0,0,0,255],(page*128*64+index)*4)));
    writeFileSync(process.env.HB_TEST_PREVIEW+'.phases.png',PNG.sync.write(runningPreview));
}
clearCpuPage();assert.equal(previewTest.stage,'idle');
clickPreviewTest(47000,true);clickPreviewTest(47010,true);poll(48010,0,1100,150);poll(48020,1,1100,150);
tickPreviewTest(54000);assert.equal(previewTest.stage,'error','status failure aborts instead of presenting a result');
assert.equal(launchpadPreviewFrozen(),false);
cancelPreviewTest();clickPreviewTest(55000,true);clickPreviewTest(55010,true);
poll(56010,0,1100,150);poll(56020,1,1100,150);
for(let now=57020;now<=76020;now+=1000)poll(now,1,1100,150);
poll(76040,0,1100,150);assert.equal(launchpadPreviewFrozen(),false);
poll(77040,0,1100,150);poll(77060,1,1100,150);
for(let now=78060;now<=97060;now+=1000)poll(now,1,1100,150);
poll(97080,0,1100,150);
poll(98080,0,1100,150);poll(98100,1,1100,150);assert(isMovePreviewFrozen());
clearCpuPage();assert.equal(launchpadPreviewFrozen(),false,'Back/page exit immediately restores external previews');
assert.equal(isMovePreviewFrozen(),false,'Back/page exit immediately restores Move previews');
cancelPreviewTest();clickPreviewTest(77000,true);
renderCpuView(buildCpuPageVM());assert.equal(overflow,false,'instructions also fit');
assert(previewTestLines().some(line=>line.includes('20S')));
cancelPreviewTest();
engine.status.play=0;seqState.playing=false;
clickPreviewTest(78000,true);clickPreviewTest(78010,true);
assert.equal(previewTest.stage,'starting','stopped transport starts without manual preparation');
assert(nativeWrites.every(([key])=>key!=='state'),'test does not replace the set');
engine.status.play=1;poll(78030,0,1100,150);assert.equal(previewTest.stage,'settle');
const restoreStart=nativeWrites.length;
cancelPreviewTest();for(let repeat=0;repeat<8;repeat++)seqEngineTick();
assert(nativeWrites.slice(restoreStart).some(([key,value])=>key==='cmd'&&value.split(';').includes('stop')),
    'cancel stops playback if the test started it');
// Default quick capture needs no Launchpad and no listening comparison.
appState.currentView=VIEW_CPU;setFlag('hblaunchpad',0);
engine.status.play=1;seqState.playing=true;
const quickPoll=(now,enabled,milliseconds,tone='2,262836,0,0,132300')=>{
    engine.status.aprof=sampleAudio(enabled,1800)+`,2,2,3,4000,700,ch3:midi_fx1:surface_view0,${milliseconds}`;
    engine.status.rprof=sampleRequests(enabled,1450);
    engine.status.tonecheck=tone;
    for(let repeat=0;repeat<8;repeat++)seqEngineTick();
    tickPreviewTest(now);
};
const quickFiles = new Map();
const quickWrite = globalThis.host_write_file, quickRead = globalThis.host_read_file;
globalThis.host_write_file = (path, content) => { quickFiles.set(path, content); return true; };
globalThis.host_read_file = path => quickFiles.get(path) ?? null;
const { TRACK_COUNT: queueTrackCount } = await import('../dist/esm/track/ref.js');
const queuePorts = Array.from({ length: queueTrackCount }, (_, track) => portFor(track));
const queueGetters = queuePorts.map(port => port.getParam);
let queueReads = 0, queueVersionReads = 0, queueActivations = 8;
queuePorts.forEach((port, track) => { port.getParam = key => {
    if (key === 'midi_fx1:hb_chord_queue_diagnostics') {
        queueReads++;
        return track === 0 ? `qd1|100|${queueActivations}|2|1|0|1|0.375|32|32.375|1` : '';
    }
    if (key === 'midi_fx1:hb_chord_queue_status') { queueReads++; return track === 0 ? 'cq1|4|36|C|G|1|0|4|1|0|4|C|G|F|D' : ''; }
    if (key === 'midi_fx1:version') { queueVersionReads++; return track === 0 ? '0.2.313-test' : ''; }
    return queueGetters[track].call(port, key);
}; });
const { cpuDetail: queueCpuDetail } = await import('../dist/esm/seq/cpu-page.js');
queueCpuDetail.page = 1; clickJog();assert.equal(previewTest.quick,true);assert.equal(previewTest.stage,'intro');
assert(previewTestLines().some(line=>line.includes('35 SECONDS')));
clickPreviewTest(100000);assert.equal(previewTest.stage,'settle');
engine.status.workerbuild='synthetic-quick-build';
quickPoll(101000,0,0);assert.equal(previewTest.stage,'arming');
assert.equal(queueReads, queueTrackCount * 2);
assert.equal(queueVersionReads, queueTrackCount);
const quickStartTempo = seqState.bpmX100;
quickPoll(101010,1,10,'1,0,0,0,0');assert.equal(previewTest.stage,'run');
assert.equal(launchpadPreviewFrozen(),false);assert.equal(isMovePreviewFrozen(),false);
quickPoll(102010,1,1010);assert.equal(previewTest.remaining,34);
clearCpuPage();appState.currentView=0;
quickPoll(104010,1,3010);assert.equal(previewTest.stage,'run','capture survives navigating to performance controls');
openCpuPage();assert.equal(previewTest.stage,'run','reopening does not reset the capture');
assert.equal(queueReads, queueTrackCount * 2, 'no queue polling during capture');
assert.equal(queueVersionReads, queueTrackCount, 'no version reads during capture');
assert.equal(quickFiles.size, 0, 'no report writes during capture');
engine.status.bpm = quickStartTempo + 500;
engine.status.mca = 1; engine.status.mcs = 1; engine.status.mcv = '1.' + '00'.repeat(12);
queueActivations = 16;
quickPoll(136020,0,35005);assert.equal(previewTest.stage,'results');
assert.equal(queueReads, queueTrackCount * 4, 'exactly two bounded snapshots');
assert.equal(quickFiles.size, 1);
const quickReport = JSON.parse(quickFiles.get(previewTest.reportPath));
assert.equal(quickReport.format, 'movy-audio-check-v1');
assert.equal(quickReport.complete, true);
assert.equal(quickReport.engineBuild, 'synthetic-quick-build');
assert.equal(quickReport.setupBefore.engineBuild, 'synthetic-quick-build');
assert.equal(quickReport.setupAfter.bpmX100, seqState.bpmX100);
assert.equal(quickReport.setupBefore.bpmX100, quickStartTempo, 'start context is retained after live settings change');
assert.equal(quickReport.setupAfter.bpmX100, quickStartTempo + 500, 'end context records the changed tempo');
assert.equal(quickReport.setupBefore.nativeMicrophoneListening, null, 'missing native evidence remains unknown');
assert.equal(quickReport.setupAfter.nativeMicrophoneListening, true, 'native microphone observation is retained');
assert.equal(quickReport.setupBefore.setUuid, quickReport.setupAfter.setUuid);
assert.equal(quickReport.setupBefore.launchpadMode, 0);
assert.equal(quickReport.queueBefore[0].moduleVersion, '0.2.313-test');
assert.equal(quickReport.queueAfter[1].moduleVersion, null);
assert.equal(queueVersionReads, queueTrackCount * 2, 'versions read only at endpoints');
engine.status.bpm = quickStartTempo;
delete engine.status.mca; delete engine.status.mcs; delete engine.status.mcv;
assert.equal(quickReport.queueBefore[0].diagnostics.activations, 8);
assert.equal(quickReport.queueAfter[0].diagnostics.activations, 16);
assert.equal(quickReport.queueAfter[0].diagnostics.recoveries, 2);
assert.equal(quickReport.queueAfter[1].diagnostics, null, 'unavailable is not zero');
assert.equal(quickReport.captures[0].seconds, 35.005);
assert(previewTestLines().at(-1).includes('LOG SAVED'));
queuePorts.forEach((port, track) => { port.getParam = queueGetters[track]; });
globalThis.host_write_file = quickWrite; globalThis.host_read_file = quickRead;
assert.equal(previewTest.captures.length,1);
assert.equal(previewTest.captures[0].gapRequest,'ch3:midi_fx1:surface_view0');
assert(previewTestLines()[0].includes('PCM OK'));
renderCpuView(buildCpuPageVM());assert.equal(overflow,false);
const quickFrame=pixels.slice();
if(process.env.HB_QUICK_PREVIEW){
    const {PNG}=await import('pngjs');const {writeFileSync}=await import('node:fs');
    const png=new PNG({width:128,height:64});
    quickFrame.forEach((value,index)=>png.data.set(value?[212,208,200,255]:[0,0,0,255],index*4));
    writeFileSync(process.env.HB_QUICK_PREVIEW,PNG.sync.write(png));
}
const frozenQuick=JSON.stringify(previewTest.captures);
quickPoll(136040,0,99000,'2,100000,12,100,132300');
assert.equal(JSON.stringify(previewTest.captures),frozenQuick,'later status cannot replace the result');
previewTest.captures[0].tone=[2,200000,3,100,132300];assert(previewTestLines()[0].includes('PCM FAIL'));
previewTest.captures[0].tone=[3,200000,0,0,10000];assert(previewTestLines()[0].includes('INCOMPLETE'));
clickJog();assert.equal(previewTest.stage,'intro','one-screen result can restart the short check');
cancelPreviewTest();clickPreviewTest(120000);clickPreviewTest(120010);
quickPoll(121010,0,0);quickPoll(121020,1,10);
quickPoll(164030,1,12000);assert.equal(previewTest.stage,'error','live status without completion cannot claim a result');
cancelPreviewTest();
queueCpuDetail.page = 0;
// Start Live Check from the hardware Audio page. No auto-play, tone or recording.
{
    const previousNow = Date.now;
    let clock = 170000;
    Date.now = () => clock;
    globalThis.host_write_file = (path, content) => { quickFiles.set(path, content); return true; };
    globalThis.host_read_file = path => quickFiles.get(path) ?? null;
    const shiftClick = () => {
        onMidiMessageInternal([176,MoveShift,127]); clickJog(); onMidiMessageInternal([176,MoveShift,0]);
    };
    const pollLive = (now, enabled, elapsed) => quickPoll(clock = now, enabled, elapsed, '0,0,0,0,0');
    const startWrites = nativeWrites.length;
    setFlag("hblaunchpad",2); tickLaunchpad(clock); tickLaunchpad(clock+10); tickLaunchpad(clock+20);
    engine.status.play=0; seqState.playing=false; openCpuPage();
    onMidiMessageInternal([176,MoveMainKnob,1]);
    assert.equal(queueCpuDetail.page, 1);
    shiftClick();
    assert.equal(previewTest.stage, 'intro');
    assert(previewTestLines()[0].startsWith('LIVE CHECK'));
    renderCpuView(buildCpuPageVM());
    clickJog();
    assert.equal(previewTest.stage, 'settle');
    pollLive(171000,0,0); pollLive(171010,1,10);
    assert.equal(previewTest.stage, 'run');
    renderCpuView(buildCpuPageVM());
    const commands = nativeWrites.slice(startWrites).filter(([key])=>key==='cmd').flatMap(([,value])=>value.split(';'));
    assert(commands.includes('lcapture'));
    assert(!commands.some(value => ['play','stop','acapture','ocapture','icapture'].includes(value)));
    clearCpuPage(); appState.currentView = 0;
    engine.status.play=1; pollLive(172000,1,1000);
    assert.equal(previewTest.stage, 'run', 'playback may start during Live Check');
    const edge = (status,source=0) => surfaceInput.enqueue(source,
        {track:5,status,note:11,pitch:48,value:status===128?0:88,shift:0,row:-1,full:0});
    edge(144,1); edge(160); assert(surfaceInput.flush());
    onMidiMessageExternal([144,11,99]); clock+=2; onMidiMessageExternal([160,11,75]); onMidiMessageExternal([128,11,0]);
    acknowledge=false; clock+=3; assert(!surfaceInput.flush());
    acknowledge=true; clock+=12; assert(surfaceInput.flush());
    edge(144); surfaceInput.release(0); assert(surfaceInput.flush());
    edge(144); clock--; assert(surfaceInput.flush()); // wall clock reversed
    edge(128);
    engine.status.play=0; pollLive(206010,0,35000);
    assert.equal(previewTest.stage, 'results');
    const liveReport=JSON.parse(quickFiles.get(previewTest.reportPath));
    assert.equal(liveReport.mode,'live');
    assert(!('tone' in liveReport.captures[0]));
    assert.deepEqual(liveReport.captures[0].launchpadTiming,{
        noteOns:3,noteOffs:2,completedBursts:1,cancelledBursts:2,incompleteFlushes:1,
        pending:true,peakWaitMs:5,peakDrainMs:17,
    });
    assert(surfaceInput.flush()); assert.equal(surfaceInput.stopTiming(),undefined);
    if (process.env.HB_LIVE_REPORT) (await import('node:fs')).writeFileSync(process.env.HB_LIVE_REPORT, JSON.stringify(liveReport));
    pollLive(206500,0,35000);
    openCpuPage();
    assert.equal(previewTest.stage,'results','retain an unseen background result');
    assert(previewTestLines().some(line => line.includes('WAIT 5MS') && line.includes('DRAIN 17MS')));
    renderCpuView(buildCpuPageVM()); assert.equal(overflow,false);
    clearCpuPage(); assert.equal(previewTest.stage,'idle','Back dismisses a seen live result');
    openCpuPage(); onMidiMessageInternal([176,MoveMainKnob,1]); shiftClick(); clickJog();
    pollLive(208000,0,0); pollLive(208010,1,10); pollLive(243020,0,35010);
    assert(previewTestLines().includes('NO COMPLETE LP BURSTS'));
    assert.equal(previewTest.captures[0].launchpadTiming.peakDrainMs,null);
    clickJog(); clickJog(); pollLive(244030,0,0); pollLive(244040,1,10);
    assert.equal(previewTest.stage,'run');
    const savedCount=quickFiles.size;
    clickJog();
    assert.equal(previewTest.stage,'idle');
    assert.equal(surfaceInput.stopTiming(),undefined);
    assert.equal(quickFiles.size,savedCount,'cancel never saves a partial report');
    clearCpuPage();
    Date.now=previousNow;
    setFlag("hblaunchpad",0); tickLaunchpad(clock);
    globalThis.host_write_file=quickWrite; globalThis.host_read_file=quickRead;
    engine.status.play=1; seqState.playing=true;
    console.log('Live Check: real jog path, passive transport, retries, release, clock reversal, background results, idle and cancel pass');
}
console.log('Quick check: audio-page jog, Launchpad-off support, engine deadline acknowledgement, one frozen screen, failure/incomplete distinction and timeout pass');
diagnosticPort.getParam=diagnosticGet;unloadLaunchpad();
console.log('Guided preview test: real jog, timed A/B/C, fresh acknowledgements, stable photos, live input, both preview gates and restoration pass');

// Sharing never substitutes a different layout or an old/failed native read.
const { matchingMovePreview, setMovePreviewFrozen } = await import('../dist/esm/keyboard/harmony-pads.js');
const { padMapFor, baseNoteFor } = await import('../dist/esm/keyboard/state.js');
setPhase('ready');setMovePreviewFrozen(false);selectTrack(0);seqState.holdStep=-1;
keyboardState.mode=1;keyboardState.layout=3;keyboardState.scale=0;keyboardState.rootPc=0;
let sharedReads=0, rejectGeometry=false, rejectRead=false;
portFor(0).setParam=(key,value)=>!(rejectGeometry&&key.endsWith('pad_preview_inputs'));
portFor(0).getParam=key=>{
    if(key.includes('surface_view'))sharedReads++;
    return rejectRead?'':frame();
};
const geometry=()=>previewPayload(buildSurfaceCells(padMapFor(0),3,false),true);
refreshHarmonyPads(0,199900);refreshHarmonyPads(0,200000);
assert(matchingMovePreview(0,geometry(),200001),'fresh exact Move geometry can be shared');
assert.equal(matchingMovePreview(1,geometry(),200001),null,'track ownership is exact');
assert.equal(matchingMovePreview(0,geometry()+'x',200001),null,'geometry is exact');
assert.equal(matchingMovePreview(0,geometry(),199999),null,'clock rollback cannot reuse');
assert.equal(matchingMovePreview(0,geometry(),200050),null,'50 ms old snapshot expires');
setMovePreviewFrozen(true);
assert.equal(matchingMovePreview(0,geometry(),200002),null,'diagnostic freeze cannot lend a stale frame');
setMovePreviewFrozen(false);refreshHarmonyPads(0,200010);
unloadLaunchpad();setFlag('hblaunchpad',2);
tickLaunchpad(200011);tickLaunchpad(200012);tickLaunchpad(200013);
assert.equal(sharedReads,0,'matching lower bank needs no duplicate native render');
tickLaunchpad(200063);
assert.equal(sharedReads,1,'different upper bank still uses native production renderer');
rejectRead=true;refreshHarmonyPads(0,200080);
assert.equal(matchingMovePreview(0,geometry(),200081),null,'failed reads invalidate the shared result');
rejectRead=false;rejectGeometry=true;keyboardState.octave[0]++;
refreshHarmonyPads(0,200150);
assert.equal(matchingMovePreview(0,geometry(),200151),null,'unacknowledged geometry cannot be shared');
rejectGeometry=false;unloadLaunchpad();
console.log('Shared preview: exact track/geometry, freshness, clock rollback, freeze, failed read/write and duplicate-read elimination pass');

// No physical Launchpad is connected: independently exercise each workload.
const {setLaunchpadIsolation,launchpadIsolationMetrics,launchpadAvailable}=await import('../dist/esm/surfaces/launchpad.js');
cancelPreviewTest();setFlag('hblaunchpad',0);appState.currentView=VIEW_CPU;
let isolationReads=0;
const isolationPort=portFor(appState.activeTrack.index),originalIsolationGet=isolationPort.getParam;
isolationPort.getParam=key=>{if(key.includes('surface_view')){isolationReads++;return frame();}return originalIsolationGet(key);};
for(const mode of ['off','route','preview','led']){
    setLaunchpadIsolation(mode);
    const sentBefore=sent.length,claimsBefore=claims.length,readsBefore=isolationReads;
    for(let now=300000;now<302000;now+=50)tickLaunchpad(now);
    assert.equal(isolationReads>readsBefore,mode==='preview',mode+' preview isolation');
    assert.equal(sent.length>sentBefore,mode==='led',mode+' output isolation');
    assert.equal(claims.slice(claimsBefore).some(entry=>entry[1]===254),mode==='route',mode+' routing isolation');
    const metrics=launchpadIsolationMetrics();
    if(mode==='led')assert(metrics.packets>0);
    if(mode==='preview')assert(metrics.reads>0);
}
setLaunchpadIsolation(null);
// Explicit isolation mode remains available to the controller.
engine.status.play=1;seqState.playing=true;clickPreviewTest(399000,false,true);
assert(previewTest.isolation);assert(previewTestLines()[0].includes('ISOLATION'));
const savedReports=new Map();
const previousWrite=globalThis.host_write_file,previousRead=globalThis.host_read_file;
globalThis.host_write_file=(path,content)=>{savedReports.set(path,content);return true;};
globalThis.host_read_file=path=>savedReports.get(path)??null;
clickPreviewTest(400000);
for(let phase=0;phase<4;phase++){
    const start=401000+phase*37000;
    quickPoll(start,0,0);assert.equal(previewTest.stage,'arming');
    quickPoll(start+10,1,10,'1,0,0,0,0');assert.equal(previewTest.stage,'run');
    assert.equal(previewTest.pass,phase);
    for(let now=start+20;now<start+1020;now+=50)tickLaunchpad(now);
    assert.equal(savedReports.size,0,'no disk writes during measurements');
    quickPoll(start+35020,0,35005);
}
assert.equal(previewTest.stage,'results');assert.equal(previewTest.captures.length,4);
assert.equal(savedReports.size,1);assert(previewTest.reportPath);
const report=JSON.parse(savedReports.get(previewTest.reportPath));
assert.equal(report.format,'movy-x-isolation-v1');assert.equal(report.captures.length,4);
assert(previewTestLines().at(-1).includes('LOG SAVED'));
renderCpuView(buildCpuPageVM());assert.equal(overflow,false);
tickLaunchpad(600000);assert.equal(launchpadAvailable(),false,'saved Off setting restored');
cancelPreviewTest();clickPreviewTest(700000,false,true);clickPreviewTest(700001);
quickPoll(701002,0,0);quickPoll(701012,1,10,'1,0,0,0,0');
cancelPreviewTest();tickLaunchpad(701020);assert.equal(launchpadAvailable(),false,'cancel restores saved setting');
globalThis.host_write_file=previousWrite;globalThis.host_read_file=previousRead;
isolationPort.getParam=originalIsolationGet;
console.log('Disconnected X isolation: independent routing/preview/TX, four acknowledged captures, one verified report, cancel and restoration pass');

// Real jog now selects worker comparison. Native statuses, not UI timers, end phases.
cancelPreviewTest();engine.status.play=1;seqState.playing=true;openCpuPage();clickPreviewTest(799000,false,false,true);
assert(previewTest.workers);assert(previewTestLines()[0].includes('WORKER'));
savedReports.clear();
globalThis.host_write_file=(path,content)=>{savedReports.set(path,content);return true;};
globalThis.host_read_file=path=>savedReports.get(path)??null;
clickPreviewTest(800000);
engine.status.workerbuild='0.34.1-hbclean.188';
for(let phase=0;phase<3;phase++) {
    const start=801000+phase*37000;
    engine.status.workerprof='0,0,0,0,0,0,0,0,0,0,0,0,0,0';
    quickPoll(start,0,0);assert.equal(previewTest.stage,'arming');
    engine.status.workerprof=`1,${phase===1?1:0},0,10,0,0,0,0,0,0,0,0,0,0`;
    quickPoll(start+10,1,10,'1,0,0,0,0');assert.equal(previewTest.stage,'run');
    assert.equal(savedReports.size,0,'no report writes during measured phases');
    engine.status.workerprof=`0,0,0,12000,${phase===1?12000:0},${phase===1?0:100},300,700,50,120,60,800,70,900`;
    quickPoll(start+35020,0,35005);
}
assert.equal(previewTest.stage,'results');assert.equal(savedReports.size,1);
const workerReport=JSON.parse(savedReports.get(previewTest.reportPath));
assert.equal(workerReport.complete,true);assert.equal(workerReport.engineBuild,'0.34.1-hbclean.188');
assert.deepEqual(workerReport.conditions,['PARALLEL 1','SERIAL','PARALLEL 2']);
assert.equal(workerReport.captures[1].worker[4],12000);
renderCpuView(buildCpuPageVM());assert.equal(overflow,false);
cancelPreviewTest();clickPreviewTest(1000000,false,false,true);clickPreviewTest(1000001);
quickPoll(1001002,0,0);
engine.status.workerprof='1,1,0,10,0,0,0,0,0,0,0,0,0,0';
quickPoll(1001012,1,10,'1,0,0,0,0');
setFlag('hblaunchpad',2);tickPreviewTest(1001020);
assert.equal(previewTest.stage,'error','changed workload invalidates comparison');
assert.equal(JSON.parse(savedReports.get(previewTest.reportPath)).complete,false);
for(let repeat=0;repeat<8;repeat++)seqEngineTick();
assert(nativeWrites.some(([key,value])=>key==='cmd' && value.split(';').includes('aprof_off')),'failure sends native restore command');
cancelPreviewTest();
globalThis.host_write_file=previousWrite;globalThis.host_read_file=previousRead;
console.log('Worker comparison: real jog, three acknowledged phases, one report, unchanged workloads and failure restoration pass');

// Default jog selects host output capture; legacy idle comparison remains testable.
const { outputCapture, outputCaptureLines }=await import('../dist/esm/seq/output-capture.js');
engine.status.play=1;seqState.playing=true;openCpuPage();clickJog();
assert.equal(outputCapture.stage,'intro');assert.equal(outputCaptureLines()[0],'HOST OUTPUT CHECK');
renderCpuView(buildCpuPageVM());assert.equal(overflow,false);cancelPreviewTest();
clickPreviewTest(1099990,false,false,false,true);
assert(previewTest.thread);assert(previewTestLines()[0].includes('65 SECONDS'));
savedReports.clear();
globalThis.host_write_file=(path,content)=>{savedReports.set(path,content);return true;};
globalThis.host_read_file=path=>savedReports.get(path)??null;
clickPreviewTest(1100000);
assert.equal(previewTest.stage,'starting');
engine.status.play=0;seqState.playing=false;quickPoll(1100010,0,0);
quickPoll(1101011,0,0);assert.equal(previewTest.stage,'arming');
engine.status.idleprobe='1,0;1,0,0,0,0,0,0,0;0,0,0,0,0,0,0,0;0,0,0,0,0,0,0,0';
engine.status.threadprof='1;'+Array(9).fill('1,1,100,40,900,100,1,400,450,800,preview').join(';');
quickPoll(1101010,1,10,'1,0,0,0,0');assert.equal(previewTest.stage,'run');
quickPoll(1136010,1,35010);assert.equal(previewTest.stage,'run','must run longer than old 35-second deadline');
assert.equal(savedReports.size,0);
engine.status.threadprof='0;'+Array(9).fill('22000,22000,100,40,900,100,1,400,450,800,preview').join(';');
engine.status.pressuretrace='0,0,12,0,0;3000,2,2,2,2,10,10,2,2;3100,2,2,2,2,10,0,2,2;3200,2,2,2,2,10,10,2,2;2900,0,0,0,0,0,0,0,0;1,0,0,68,100';
engine.status.idleprobe='0,0;6800,6799,10,1,4400,950,1500,3000;6800,6800,5,0,3100,20,45,3050;6800,6800,10,1,4300,940,1450,2900;20000,1,0,4400,1500,2900,1200';
quickPoll(1166020,0,65005);
assert.equal(previewTest.stage,'results');assert.equal(savedReports.size,1);
const threadReport=JSON.parse(savedReports.get(previewTest.reportPath));
assert.equal(threadReport.format,'movy-idle-test-v1');assert.equal(threadReport.complete,true);
assert.equal(threadReport.captures[0].thread.parameterRead.cpuAtWallPeakUs,100);
assert.equal(threadReport.captures[0].thread.parameterRead.cpuPeakUs,400);
assert.equal(threadReport.captures[0].idle.phases[1][5],20);
assert.equal(threadReport.captures[0].idle.header[1],0);
assert.deepEqual(threadReport.captures[0].idle.gaps[0],[20000,1,0,4400,1500,2900,1200]);
assert.equal(seqState.playing,false,'idle test leaves transport stopped');
renderCpuView(buildCpuPageVM());assert.equal(overflow,false);
cancelPreviewTest();globalThis.host_write_file=previousWrite;globalThis.host_read_file=previousRead;
console.log('Host-output jog and legacy thread test: native 65-second completion, paired timing, one report and display bounds pass');

// Exercise the production loader. Preview polling can happen after the first
// pad, and a blocked batch from the old set must never reach the new chains.
{
    unloadLaunchpad();
    const {installMockFs}=await import('./mock-fs.mjs');
    const activeSet='/data/UserData/schwung/active_set.txt';
    const fs=installMockFs();
    installMockEngine();
    const sets=await import('../dist/esm/seq/set-session.js');
    sets.resetSetSession();
    setFlag('setcommit',0);
    const blocking=globalThis.host_module_set_param_blocking;
    const records=[];
    let busy=false;
    globalThis.host_module_set_param_blocking=(key,value,timeout)=>{
        if(key==='state'||key.startsWith('surface_'))records.push([key,value]);
        return key.startsWith('surface_')?!busy:blocking(key,value,timeout);
    };
    function loadSet(name){
        fs.files[activeSet]=name+'\n'+name;
        for(let step=0;step<200;step++){seqEngineTick();sets.sessionTick();}
        assert(sets.sessionReady());
        assert.equal(sets.currentSetUuid(),name);
        keyboardState.mode=1;keyboardState.layout=3;keyboardState.scale=0;
        keyboardState.rootPc=0;keyboardState.octave.fill(4);selectTrack(5);
        setFlag('hblaunchpad',2);
        portFor(5).getParam=key=>key.includes('surface_view')?frame():'';
        portFor(5).setParam=(key,value)=>{writes.push([5,key,value]);return true;};
    }
    loadSet('__pending-2-3');
    tickLaunchpad(0);tickLaunchpad(10);tickLaunchpad(20);tickLaunchpad(80);
    onMidiMessageExternal([144,11,111]);tickLaunchpad(130);
    assert.equal(records.at(-1)[0],'surface_events');
    records.length=0;
    loadSet('Set-A'); // Provisional ID resolves to the same live Set.
    tickLaunchpad(190);
    onMidiMessageExternal([128,11,0]);tickLaunchpad(200);
    assert.deepEqual(records.map(([key])=>key),['surface_events'],'rename keeps the original hold');
    assert.deepEqual(records[0][1].split(',').slice(1,4),['5','128','11']);
    for(const reload of [false,true]){
        onMidiMessageExternal([144,12,90]);
        busy=true;assert(!flushLaunchpadInput());
        records.length=0;
        if(reload)sets.reloadCurrentSet();
        loadSet('Set-B');
        assert.deepEqual(records.map(([key])=>key),['surface_release_source','state'],
            'the stale batch is cancelled before loading, even on a same-ID restore');
        const fence=records[0][1];
        const start=writes.length;

        busy=false;
        if(!reload)tickLaunchpad(Date.now()); // second pass starts with input before any poll
        onMidiMessageExternal([144,11,88]);onMidiMessageExternal([128,11,0]);
        tickLaunchpad(Date.now()+60);tickLaunchpad(Date.now()+120);
        assert(records.filter(([key])=>key==='surface_release_source').every(([,value])=>value===fence));
        const result=records.filter(([key])=>key==='surface_events');
        assert.equal(result.length,1);
        assert.deepEqual(result[0][1].split(';').map(event=>event.split(',').slice(1,6).map(Number)),
            [[5,144,11,48,88],[5,128,11,48,0]],'first note belongs to the new track and stale note 12 never arrives');
        assert.deepEqual(writes.slice(start).filter(([,key])=>key.includes('surface_')).map(([,key])=>key),
            ['midi_fx1:surface_enabled','midi_fx1:surface_preview0','midi_fx1:surface_preview1']);
    }
    unloadLaunchpad();
}
console.log('Launchpad Sets: rename retains the hold, switch and reload cancel retries and rebuild both banks');

// Run last so host changes can rebuild the real ports and track models.
{
    const { setMovyTracks } = await import('../dist/esm/track/host-mode.js');
    const direct = [], queued = [];
    const blocking = globalThis.host_module_set_param_blocking;
    globalThis.shadow_send_midi_to_dsp = data => direct.push([...data]);
    globalThis.host_module_set_param_blocking = (key, value, timeout) => {
        if (key === 'surface_events') {
            for (const row of value.split(';')) queued.push(row.split(',').slice(1, 6).map(Number));
        }
        return blocking(key, value, timeout);
    };
    keyboardState.mode=1; keyboardState.layout=1; keyboardState.scale=0; keyboardState.rootPc=0;
    keyboardState.columnOffset=0; keyboardState.octave.fill(4); seqState.fullVelocity=false;
    selectTrack(1);
    for (const profile of [1,2,3]) {
        // The last and first columns of adjacent Inline rows share pitch 48.
        const first = launchpadNote(profile,15), second = launchpadNote(profile,16);
        for (const nativeFirst of [false,true]) {
            setMovyTracks(nativeFirst);
            setFlag('hblaunchpad',profile);
            tickLaunchpad(10); tickLaunchpad(20); tickLaunchpad(30);
            direct.length=0; queued.length=0;
            const hostKey = nativeFirst ? second : first, chainKey = nativeFirst ? first : second;
            onMidiMessageExternal([144,first,87]); assert(flushLaunchpadInput());
            setMovyTracks(!nativeFirst);
            onMidiMessageExternal([144,second,92]);
            onMidiMessageExternal([160,hostKey,40]); onMidiMessageExternal([160,chainKey,41]);
            onMidiMessageExternal([128,first,0]); onMidiMessageExternal([144,second,0]);
            assert(flushLaunchpadInput());
            assert.deepEqual(direct,[[145,48,nativeFirst?92:87],[161,48,40],[129,48,0]],
                'a held direct note stays on the original slot even with the same pitch on the new host');
            assert.deepEqual(queued,[[1,144,chainKey,48,nativeFirst?87:92],[1,160,chainKey,48,41],[1,128,chainKey,48,0]],
                'the chain owns its pressure and release independently of the shadow slot');
            unloadLaunchpad();
        }
        setMovyTracks(false);
        setFlag('hblaunchpad',profile);
        tickLaunchpad(40); tickLaunchpad(50); tickLaunchpad(60);
        direct.length=0;
        onMidiMessageExternal([144,first,87]);
        setMovyTracks(true); setMovyTracks(false);
        onMidiMessageExternal([144,second,92]); onMidiMessageExternal([128,first,0]);
        assert.deepEqual(direct,[[145,48,87]],'rebuilding the same slot retains alias ownership');
        setMovyTracks(true); unloadLaunchpad();
        assert.deepEqual(direct,[[145,48,87],[129,48,0]],'teardown releases the last alias on the original slot');
    }

    // Same keyboard and same track, two different HB instances. Steady-state
    // frame sharing may cross a port cache reset but must never cross hosts.
    setMovyTracks(false);
    keyboardState.layout = 3; seqState.holdStep = -1;
    const { resetPorts } = await import('../dist/esm/track/registry.js');
    const moveGeometry = () => previewPayload(buildSurfaceCells(padMapFor(1),3,false),true);
    const previewWrites = [], enabled = [];
    function observeHost() {
        const port = portFor(1);
        port.setParam = (key,value) => {
            if (key === 'midi_fx1:pad_preview_inputs') previewWrites.push(port.track.kind);
            if (key === 'midi_fx1:surface_enabled') enabled.push([port.track.kind,value]);
            return true;
        };
        port.getParam = key => key.includes('view') ? frame() : '';
    }
    observeHost();
    refreshHarmonyPads(1,2000000); refreshHarmonyPads(1,2000060);
    assert(matchingMovePreview(1,moveGeometry(),2000061));
    previewWrites.length=0; resetPorts(); observeHost();
    assert(matchingMovePreview(1,moveGeometry(),2000062),'same destination survives registry refresh');
    refreshHarmonyPads(1,2000062);
    assert.equal(previewWrites.length,0,'an unrelated port reset cannot force an extra geometry write');
    setFlag('hblaunchpad',2);
    tickLaunchpad(2000062); tickLaunchpad(2000063); tickLaunchpad(2000064);
    setMovyTracks(true); observeHost();
    assert.equal(matchingMovePreview(1,moveGeometry(),2000065),null,'same index on another host must reject stale Move feedback');
    refreshHarmonyPads(1,2000065);
    assert.deepEqual(previewWrites,['movy'],'the new host receives Move geometry immediately');
    tickLaunchpad(2000065); unloadLaunchpad();
    assert.deepEqual(enabled,[['host','1'],['movy','1'],['host','0'],['movy','0']],
        'both endpoints release their Launchpad previews');
}
console.log('Launchpad host changes: original ports, pressure, aliases, Move previews and teardown pass');
