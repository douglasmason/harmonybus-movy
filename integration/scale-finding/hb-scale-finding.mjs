import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {installEnv} from './env.mjs';
installEnv();
await import('../dist/esm/app/globals.js');
const {installMockEngine}=await import('./mock-engine.mjs');
installMockEngine();
const {seqEngineTick,parseStatusForTest,scaleMicNativeFrame}=await import('../dist/esm/seq/engine.js');
seqEngineTick();
const {appState,VIEW_KNOBS}=await import('../dist/esm/app/state.js');
const {seqState}=await import('../dist/esm/seq/state.js');
const {keyboardState}=await import('../dist/esm/keyboard/state.js');
const {selectTrack}=await import('../dist/esm/track/focus.js');
const {portFor}=await import('../dist/esm/track/registry.js');
const {seqHandleMidi}=await import('../dist/esm/seq/router.js');
function tapKnob(number){
    assert(seqHandleMidi([144,number-1,127],false));
    assert(seqHandleMidi([128,number-1,0],false));
}
const {padsPlayNotes}=await import('../dist/esm/seq/router-pads.js');
const {ledFrameReset}=await import('../dist/esm/seq/led-cache.js');
const buttons=await import('../dist/esm/seq/router-buttons.js');
const scale=await import('../dist/esm/seq/scale-finding.js');
const chord=await import('../dist/esm/seq/chord-play.js');
const metadata=JSON.parse(readFileSync(process.env.HB_MODULE,'utf8'));
const writes=[];
function installTestPorts(){
    for(let track=0;track<16;track++){
        const port=portFor(track);
        const values=new Map(metadata.capabilities.chain_params.map(entry=>[
            entry.key,String(entry.default??entry.options?.[0]??'0')]));
        port.getParam=key=>{
            if(key==='midi_fx1_module')return 'harmonybus';
            const bare=key.split(':').at(-1);
            if(bare==='chain_params')return JSON.stringify(metadata.capabilities.chain_params);
            if(bare==='ui_hierarchy')return JSON.stringify(metadata.capabilities.ui_hierarchy);
            return values.get(bare)??'';
        };
        port.getMany=keys=>keys.map(key=>port.getParam(key));
        port.setParam=(key,value)=>{writes.push([track,key,value]);values.set(key.split(':').at(-1),value);return true;};
    }
}
installTestPorts();
selectTrack(3);seqState.sessionMode=false;appState.currentView=VIEW_KNOBS;
chord.setChordEnabled(false);
keyboardState.columnOffset=0;
scale.setScaleFindingEnabled(true);
assert(scale.scaleFindingActive());
assert.equal(buttons.sessionPlayMode(),8);
assert.equal(scale.scaleEvidenceWindowMs(),1800);
assert(scale.scaleFindingMidi([176,76,1]),'K6 window encoder is consumed in Family layout');
assert(scale.scaleEvidenceWindowMs()>1800,'K6 tunes aggregation in Family as well as Piano');
scale.setScaleEvidenceWindowMs(1800);
assert.equal(padsPlayNotes(),false,'Scale Finding replaces instrumental pad notes');
assert.deepEqual(scale.scaleFindingColors().filter((color,index)=>index%8===0),
    [120,120,120,120],'white tonic appears in all four rows continuously');

// Five actual Schwung Move colors in strictly increasing relative luminance.
// Importantly, the most energetic pad is the brightest *red*, not bright
// yellow, whose luminance exceeds the red LED's available sRGB palette value.
const paletteHexByIndex=new Map([[78,'#201C07'],[77,'#645817'],
    [28,'#995628'],[3,'#C93C00'],[1,'#FF4032']]);
const srgbRelativeLuminance=(hex)=>{
    const channels=[1,3,5].map(index=>parseInt(hex.slice(index,index+2),16)/255)
        .map(channel=>channel<=0.04045?channel/12.92:
            ((channel+0.055)/1.055)**2.4);
    return channels[0]*0.2126+channels[1]*0.7152+channels[2]*0.0722;
};
assert.deepEqual(scale.SCALE_EVIDENCE_PALETTE,[78,77,28,3,1],
    'dim yellow to brightest red, never full bright yellow');
const heatLuminances=scale.SCALE_EVIDENCE_PALETTE.map(color=>
    srgbRelativeLuminance(paletteHexByIndex.get(color)));
assert(heatLuminances.every((value,index)=>
    index===0||value>heatLuminances[index-1]),
    'each pitch-energy tier must be physically more luminous in nominal sRGB');
assert.equal(scale.scaleEvidenceColor(0),0,'no mic energy is black');
assert.equal(scale.scaleEvidenceColor(0.06),0,'noise floor stays black');
for(const [strength,index] of [[0.07,78],[0.21,77],[0.42,28],[0.65,3],[0.81,1],[1,1]])
    assert.equal(scale.scaleEvidenceColor(strength),index,
        'luminance-ordered detector tier for '+strength);
assert.equal(scale.scaleEvidenceColor(Number.NaN),0);
assert.equal(scale.scaleFindingColors()[1],0,
    'family mode with no pitch energy is black outside tonic column');

const fifthPad=24+4; // top Major row, fifth degree G
let choice=scale.scalePadSelection(fifthPad);
assert.equal(choice.tonic,7);
assert.equal(choice.scale,'Mixolydian');
assert.equal(choice.display,'G Mixolydian');
assert.equal(choice.supported,true);
const priorWrites=writes.length;
assert(scale.selectScaleFindingPad(fifthPad));
assert.equal(writes.length,priorWrites,'unarmed selection is strictly visual');
assert.equal(scale.scaleFindingColors()[fifthPad],11,'chosen pad is play-green');
assert.equal(scale.scaleFindingColors()[24],120,'the other reference-tonic column pad is white');
assert(scale.scaleFindingMidi([144,6,127]),'K7 touch arms selection');
assert.equal(scale.scaleFindingSnapshot().armed,true);
seqHandleMidi([144,68+fifthPad,100]); // top row, fifth pad
assert.deepEqual(writes.slice(-3),[
    [0,'midi_fx1:key_center_tonic','G'],
    [0,'midi_fx1:key_center_explicit_scale','Mixolydian'],
    [0,'midi_fx1:key_center_apply','Apply']
],'commit uses the existing shared HB key-center operation, not follower settings');
assert.equal(scale.scaleFindingSnapshot().committedPad,fifthPad);
assert.equal(scale.scaleFindingSnapshot().armed,false);
const selectedWrites=writes.length;
seqHandleMidi([128,68+fifthPad,0]);
seqHandleMidi([128,6,0]);
assert.equal(scale.scaleFindingSnapshot().armed,false,'K7 release after a pad cannot rearm');
assert.equal(writes.length,selectedWrites,'release cannot retrigger key commit');
for(const columnOffset of [-7,-1,0,1,7]){
    keyboardState.columnOffset=columnOffset;
    const column=scale.scaleTonicColumn();
    assert(column>=0&&column<8);
    for(let row=0;row<4;row++)assert.equal(scale.scaleFindingColors()[row*8+column],
        row*8+column===fifthPad?11:120,'tonic column remains white with shifting position');
}
keyboardState.columnOffset=0;
const frames=[];
globalThis.move_midi_internal_send=packet=>{frames.push([...packet]);return true;};
ledFrameReset();
assert(scale.paintScaleFinding(true),'accepted frame completes');
assert(frames.some(packet=>packet.length>=4),'real Move LED packets produced');
const unchanged=writes.length;
scale.renderScaleFinding();
assert.equal(writes.length,unchanged,'rendering never writes native parameters');
// Evidence layouts share the silent Move pad owner and the conductor-only Apply.
scale.setFinderLayout('piano');
assert.equal(scale.finderLayoutName(),'piano');
assert.equal(scale.finderPadPitch(16),0,'piano C');
assert.equal(scale.finderPadPitch(18),4,'piano E');
assert.equal(scale.finderPadPitch(20),7,'piano G');
assert.equal(scale.finderPadPitch(26),null,'unoccupied upper black-key slot');
assert.equal(scale.scaleFindingColors()[1],0,'piano notes with no detected energy are black');
const beforeEvidence=writes.length;
for(const pad of [16,18,20])assert(scale.scaleFindingMidi([144,68+pad,100]));
assert.equal(writes.length,beforeEvidence,'selecting evidence has no key or clip writes');
const evidence=scale.scaleFindingEvidenceSnapshot();
assert.equal(evidence.latchedNotes,(1<<0)|(1<<4)|(1<<7));
assert(scale.scaleFindingCandidates().some(candidate=>candidate.name==='Major'&&candidate.compatible));
const nativeNames=metadata.capabilities.chain_params.find(entry=>entry.key==='key_center_explicit_scale').options;
assert.deepEqual(evidence.candidates.map(candidate=>candidate.scale).sort(),[...nativeNames].sort(),
    'every supported engine scale has exactly one selectable identity');
const major={tonic:0,scale:'Major'};
assert(scale.selectScaleCandidate(major));
assert(scale.commitScaleFindingPreview(),'Copy commits selected tonic and scale together');
assert.deepEqual(writes.slice(-3),[
    [0,'midi_fx1:key_center_tonic','C'],
    [0,'midi_fx1:key_center_explicit_scale','Major'],
    [0,'midi_fx1:key_center_apply','Apply']
]);
assert(scale.setScaleEvidenceWindowMs(1000));
assert.equal(scale.scaleEvidenceWindowMs(),1000);
scale.setScaleMicrophoneAvailable(true);
assert(scale.setScaleMicrophoneListening(true));
const chroma=Array(12).fill(0);chroma[1]=1;chroma[3]=0.4;
assert(scale.ingestScaleChroma(chroma,10000));
assert(scale.scaleFindingEvidenceSnapshot().chroma[1]>0.6,'time-window EMA accumulates chroma');
assert(scale.scaleFindingColors()[25]>0,'audio pitch evidence is visualized');
assert.equal(scale.scaleFindingColors()[24],3,
    'first strong observation starts orange under the existing EMA smoother');
assert(scale.ingestScaleChroma(chroma,10500));
assert(scale.ingestScaleChroma(chroma,11000));
assert.equal(scale.scaleFindingColors()[24],1,
    'sustained peak C# evidence reaches the brightest red LED');
assert.equal(scale.scaleFindingColors()[0],120,
    'tonic remains white despite microphone heatmap');
assert.equal(scale.scaleFindingColors()[18],11,
    'manually latched E remains green and takes precedence over microphone heat');
const retained=scale.scaleFindingEvidenceSnapshot().chroma[1];
assert(scale.setScaleMicrophoneListening(false));
assert.equal(scale.ingestScaleChroma(Array(12).fill(0),10200),false,
    'no evidence ingress after Sample stops microphone capture');
assert.equal(scale.scaleFindingEvidenceSnapshot().chroma[1],retained,
    'stopping listening freezes evidence until X');
assert(scale.clearScaleFindingPreview(),'X clears manual and audio evidence');
assert.equal(scale.scaleFindingEvidenceSnapshot().latchedNotes,0);
assert.equal(scale.scaleFindingEvidenceSnapshot().chroma[1],0);
assert(scale.setScaleMicrophoneListening(true));
// Native DSP level codes are dBFS+96; 0 means no measurable signal. It
// rides the same existing status GET as mcv, not a new blocking IPC call.
const statusChroma=new Array(12).fill('00');statusChroma[9]='7f';
parseStatusForTest('play=0 mca=1 mcs=1 mcv=4.'+statusChroma.join('')+' mcg=4254');
const rawFrame=scaleMicNativeFrame();
assert(rawFrame,'native microphone frame parsed from existing sequencer status');
assert.equal(rawFrame.seq,4);
assert.equal(rawFrame.rmsDbfs,-30);
assert.equal(rawFrame.peakDbfs,-12);
scale.scaleFindingMicrophoneTick();
assert.deepEqual(scale.scaleNativeMicDiagnostic(),
    {seq:4,rmsDbfs:-30,peakDbfs:-12,stalled:false});
tapKnob(6);
assert.equal(scale.scaleFindingSnapshot().nativeMicDiagnosticsOpen,true);
assert(scale.renderScaleFinding()===undefined,'native diagnostics render on stock screen');
assert(scale.scaleFindingMidi([176,75,1]),'diagnostic pane safely consumes knob turns');
tapKnob(6);
assert.equal(scale.scaleFindingSnapshot().nativeMicDiagnosticsOpen,false);
for(let staleTick=0;staleTick<455;staleTick++)scale.scaleFindingMicrophoneTick();
assert.equal(scale.scaleNativeMicDiagnostic().stalled,true,
    'missing native analysis frames are shown as stalled instead of silent');
parseStatusForTest('play=0 mca=1 mcs=1 mcv=5.'+statusChroma.join('')+' mcg=0000');
scale.scaleFindingMicrophoneTick();
assert.equal(scale.scaleNativeMicDiagnostic().stalled,false,
    'fresh native analysis clears stale signal warning');
assert.equal(scale.scaleNativeMicDiagnostic().rmsDbfs,null,
    'genuinely silent input must not be mislabeled as a routing fault');
assert(scale.setScaleMicrophoneListening(false));
scale.clearScaleEvidence();

scale.setFinderLayout('inline');
assert.equal(scale.finderPadPitch(0),0);
assert.equal(scale.finderPadPitch(9),9);
// Settings overrides are hard constraints, independent of audio evidence.
// Each page uses K1..K6 for six pitch classes and K7 to turn pages.
assert(scale.setScaleNoteOverride(7,-1),'exclude the G pitch class');
assert.equal(scale.scaleNoteOverride(7),-1);
assert(!scale.scaleFindingCandidates().find(candidate=>candidate.name==='Major').compatible,
    'explicitly excluding G forbids C Major even when the mic heard G');
assert(scale.setScaleNoteOverride(7,0));
assert(scale.setScaleNoteOverride(4,1),'require E manually');
assert(scale.scaleFindingCandidates().find(candidate=>candidate.name==='Major').compatible);
scale.clearScaleEvidence();
assert.equal(scale.scaleNoteOverride(4),1,'X clears evidence, never intentional settings');
assert(scale.scaleFindingCanApply(),'manual-only scale constraints can be applied');
tapKnob(5);
assert(scale.scaleFindingSnapshot().overridePanel);
assert(scale.scaleFindingMidi([176,71,1]),'K1 on page one turns C from Auto to Require');
assert.equal(scale.scaleNoteOverride(0),1);
assert(scale.scaleFindingMidi([176,77,1]),'K7 moves to the second note page');
assert.equal(scale.scaleFindingSnapshot().overridePage,1);
assert(scale.scaleFindingMidi([176,71,127]),'K1 on page two excludes F#');
assert.equal(scale.scaleNoteOverride(6),-1);
tapKnob(5);
assert.equal(scale.scaleFindingSnapshot().overridePanel,false);
assert(scale.resetScaleNoteOverrides());
assert.deepEqual(scale.scaleFindingSnapshot().noteOverrides,Array(12).fill(0));
assert(!scale.scaleFindingCanApply(),'resetting all overrides restores empty-evidence safeguards');
const getParam=globalThis.host_module_get_param;
const phraseKey='capture_pitch_classes_3', historyReads=[];
let history=String((1<<0)|(1<<4)|(1<<7));
globalThis.host_module_get_param=key=>{
    if(key!==phraseKey)return getParam(key);
    historyReads.push(key);
    return history;
};
const keyWritesBefore=writes.length;
scale.setFinderLayout('inline');
scale.selectScaleFindingPad(18); // Manually latch D before importing the phrase.
seqHandleMidi([144,0,127],false);
seqHandleMidi([128,0,0],false);
assert.deepEqual(historyReads,[phraseKey],'only the K1 touch requests the watched track');
assert.equal(scale.scaleFindingSnapshot().latchedNotes,Number(history)|(1<<2));
assert(writes.length===keyWritesBefore,'import cannot apply a key');
const imported=scale.scaleFindingSnapshot().latchedNotes;
assert(scale.addRecentPhraseNotes());
assert.equal(scale.scaleFindingSnapshot().latchedNotes,imported,'repeated import is idempotent');
for(history of [null,'','0','4096','-1','17x']) {
    assert(!scale.addRecentPhraseNotes());
    assert.equal(scale.scaleFindingSnapshot().latchedNotes,imported,'failed read preserves existing selections');
}
scale.setScaleOverridePanel(true);
const readsBeforePanel=historyReads.length;
seqHandleMidi([144,0,127],false);
assert.equal(historyReads.length,readsBeforePanel);
scale.setScaleOverridePanel(false);
globalThis.host_module_get_param=getParam;
scale.setScaleFindingEnabled(false);
assert(!scale.scaleFindingActive());
assert(padsPlayNotes(),'normal note ownership resumes after leaving');
console.log('Scale Finding: no notes, 4x white tonic, green selection, G Mixolydian shared-key Apply, release, shift, LED packet and mode exit pass');

// The Move and browser encoder both send touch, relative CC, then release.
// Exercise the app dispatcher so a missing release cannot hide in a CC-only test.
const {setFlag}=await import('../dist/esm/seq/flags.js');
setFlag('setcommit',0);
globalThis.init();
for(let tick=0;tick<35;tick++)globalThis.tick();
installTestPorts(); // init rebuilds the track registry.
seqState.sessionMode=false;appState.currentView=VIEW_KNOBS;
scale.setScaleFindingEnabled(true);
scale.setFinderLayout('family');
scale.clearScaleFindingPreview();
scale.setScaleEvidenceWindowMs(1800);
const midi=globalThis.onMidiMessageInternal;
function gesture(number,...turns){
    midi([144,number-1,127]);
    for(const delta of turns)midi([176,70+number,delta<0?128+delta:delta]);
    midi([144,number-1,0]);
}
const snapshot=scale.scaleFindingSnapshot;
const beforeGestures=writes.length;
gesture(5,1);
assert.equal(snapshot().layout,'piano','turn K5 to change the layout');
assert.equal(snapshot().overridePanel,false);
assert.equal(scale.scaleNoteOverride(4),0,'turning K5 cannot require E');
gesture(5,-1);
assert.equal(snapshot().layout,'family');
gesture(7,1);
assert(!snapshot().armed,'an incidental K7 turn cannot arm a Family key commit');
gesture(6,1);
assert.equal(snapshot().windowMs,2250,'turn K6 to change the mic window');
assert.equal(snapshot().nativeMicDiagnosticsOpen,false);
gesture(6,-1);
assert.equal(snapshot().windowMs,1800);
gesture(5);
assert(snapshot().overridePanel);
gesture(5,1);gesture(6,-1);
assert.equal(scale.scaleNoteOverride(4),1,'K5 edits E inside overrides');
assert.equal(scale.scaleNoteOverride(5),-1,'K6 edits F inside overrides');
assert(snapshot().overridePanel);
gesture(7,1);
assert.equal(snapshot().overridePage,1);
assert.equal(snapshot().armed,false);
gesture(5,-1);gesture(6,1);
assert.equal(scale.scaleNoteOverride(10),-1);
assert.equal(scale.scaleNoteOverride(11),1);
gesture(5);
assert(!snapshot().overridePanel);
scale.resetScaleNoteOverrides();
gesture(6);
gesture(6,1);
assert(snapshot().nativeMicDiagnosticsOpen,'turns inside diagnostics leave the pane open');
assert.equal(snapshot().windowMs,1800);
gesture(6);
assert(!snapshot().nativeMicDiagnosticsOpen);
gesture(5,1);
gesture(7,1,1);
assert.equal(snapshot().candidateIndex,2);
assert(!snapshot().armed,'scrolling cannot arm a tonic change');
gesture(7,-1);
assert.equal(snapshot().candidateIndex,1);
midi([144,86,100]);midi([128,86,0]); // latched E
assert.equal(snapshot().latchedNotes,1<<4);
gesture(7);
assert(snapshot().armed);
gesture(7,1);
assert(snapshot().armed,'scrolling leaves a deliberate arm intact');
midi([144,88,100]);midi([128,88,0]); // G
assert.equal(snapshot().referenceTonic,7);
assert(!snapshot().armed);
assert.equal(writes.length,beforeGestures,'browsing and selecting a tonic never write a key');
midi([144,4,127]);
scale.setScaleFindingEnabled(false);
scale.setScaleFindingEnabled(true);
midi([128,4,0]);
assert(!snapshot().overridePanel,'a stale release after leaving Finder has no action');
console.log('Scale Finding: routed knob taps, turns, override edits, diagnostics, arming and cancellation pass');

const currentMatch=()=>{
    const state=snapshot();
    return state.candidates[state.candidateIndex].scale;
};
const pressCopy=()=>{midi([176,60,127]);midi([176,60,0]);};
const flatSeven=Array(12).fill(0);flatSeven[10]=1;
for(const layout of ['piano','inline']){
    scale.clearScaleFindingPreview();
    scale.setFinderLayout(layout);
    scale.setFinderTonic(0);
    scale.setScaleEvidenceWindowMs(120);
    scale.setScaleMicrophoneAvailable(true);
    assert(scale.setScaleMicrophoneListening(true));
    const start=writes.length;
    assert(scale.ingestScaleChroma(Array(12).fill(0.01),1000));
    assert(!snapshot().canApply&&!scale.scaleFindingCanApply(),'below the pitch threshold');
    pressCopy();
    assert.equal(writes.length,start,'background noise cannot set the key');
    for(const pad of layout==='piano'?[16,18,20]:[16,20,23]){
        midi([144,68+pad,100]);midi([128,68+pad,0]);
    }
    const initial=snapshot();
    const row=initial.candidates.findIndex(candidate=>candidate.scale==='Major');
    assert(!initial.manualCandidate&&row>0);
    gesture(7,...Array(row).fill(1));
    assert.equal(currentMatch(),'Major');
    assert(scale.ingestScaleChroma(flatSeven,1500));
    const reranked=snapshot();
    assert.notEqual(reranked.candidateIndex,row,'B flat changes the ranking');
    assert.equal(reranked.candidates[0].scale,'Lydian Dominant');
    assert.equal(currentMatch(),'Major','K7 keeps the chosen scale during live listening');
    assert(reranked.manualCandidate&&reranked.canApply);
    assert(!scale.commitScaleFindingPreview(reranked.candidates[0]),'a stale browser Apply is refused');
    assert(!scale.commitScaleFindingPreview(null),'Family Apply cannot spill into Piano or Inline');
    assert(!scale.selectScaleCandidate({...major,tonic:7}));
    assert(!scale.selectScaleCandidate({...major,scale:'unlisted'}));
    const temporary=layout==='piano'?8:1; // C sharp conflicts with C Major.
    midi([144,68+temporary,100]);
    assert.equal(currentMatch(),'Major');
    assert(!snapshot().canApply);
    pressCopy();
    midi([128,68+temporary,0]);
    assert.equal(currentMatch(),'Major','temporary notes never replace the choice');
    assert.equal(writes.length,start,'selection, stale messages and conflicts are silent');
    pressCopy();
    assert.deepEqual(writes.slice(start),[
        [0,'midi_fx1:key_center_tonic','C'],
        [0,'midi_fx1:key_center_explicit_scale','Major'],
        [0,'midi_fx1:key_center_apply','Apply']
    ],'one physical Copy applies the selected scale to the conductor');
    gesture(7,1);
    assert.equal(currentMatch(),reranked.candidates[reranked.candidateIndex+1].scale,
        'the next K7 turn starts from the new position');
    assert(scale.selectScaleCandidate(null));
    assert.equal(currentMatch(),'Lydian Dominant');
    assert(!snapshot().manualCandidate);
    assert(scale.selectScaleCandidate(initial.candidates[row]));
    assert.equal(currentMatch(),'Major','a delayed browser tap selects the original scale');
    assert(scale.commitScaleFindingPreview(major));
    assert.equal(writes.at(-2)[2],'Major');
    scale.setScaleFindingEnabled(false);
    scale.setScaleFindingEnabled(true);
    assert(!snapshot().manualCandidate,'reopening follows the best current match');
    scale.clearScaleFindingPreview();
    assert(scale.selectScaleCandidate(major));
    assert(scale.scaleFindingCanClear()&&scale.clearScaleFindingPreview());
    assert(!snapshot().manualCandidate&&!snapshot().canApply);
}
console.log('Scale Finding: live K7 choice, reranking, browser dispatch, pitch threshold and physical Copy pass');

// Exercise the whole LED pass. A second Copy painter used to toggle between
// two palettes on every tick, even when no control or microphone had moved.
const {seqLedsTick}=await import('../dist/esm/seq/leds.js');
const {WHITE_DIM,WHITE_BRIGHT}=await import('../dist/esm/seq/colors.js');
const {modeActionDescriptors,modeButtonColor}=await import('../dist/esm/seq/mode-buttons.js');
const setButton=globalThis.setButtonLED;
const copyColors=[];
globalThis.setButtonLED=(cc,color)=>{if(cc===60)copyColors.push(color);};
try{
    for(const layout of ['family','piano','inline']){
        scale.setFinderLayout(layout);
        for(const overrides of [false,true]){
            scale.setScaleOverridePanel(overrides);
            scale.clearScaleFindingPreview();
            for(let frame=0;frame<6;frame++)seqLedsTick();
            copyColors.length=0;
            for(let frame=0;frame<100;frame++)seqLedsTick();
            assert.deepEqual(copyColors,[],layout+' idle Copy LED');
            assert(scale.selectScaleFindingPad(layout==='family'?24:16));
            const ranked=snapshot().candidates;
            for(let frame=0;frame<100;frame++)seqLedsTick();
            assert.deepEqual(copyColors,[WHITE_BRIGHT],layout+' Copy brightens once');
            assert(modeActionDescriptors().find(action=>action.cc===60).available);
            assert.equal(modeButtonColor(60,WHITE_DIM),WHITE_BRIGHT);
            scale.renderScaleFinding();
            assert.equal(snapshot().candidates,ranked,'LEDs, display and snapshots reuse one ranking');
            scale.clearScaleFindingPreview();
            seqLedsTick();
            assert.deepEqual(copyColors,[WHITE_BRIGHT,WHITE_DIM],layout+' Copy dims once');
        }
    }
}finally{
    globalThis.setButtonLED=setButton;
}
scale.setScaleOverridePanel(false);
const empty=snapshot().candidates;
assert(Object.isFrozen(empty)&&empty.every(item=>Object.isFrozen(item)&&Object.isFrozen(item.notes)),
    'a browser snapshot cannot modify a cached ranking or any pitch list');
scale.setScaleMicrophoneAvailable(true);
scale.setScaleMicrophoneListening(true);
scale.setScaleEvidenceWindowMs(120);
scale.ingestScaleChroma(Array(12).fill(.01),2000);
assert.equal(snapshot().candidates,empty,'sub-threshold noise leaves the ranking intact');
scale.ingestScaleChroma(flatSeven,2500);
const heard=snapshot().candidates;
assert.notEqual(heard,empty);
assert(heard.find(match=>match.scale==='Major').compatible,'microphone evidence is advisory');
assert(scale.selectScaleCandidate(major));
assert.equal(snapshot().candidates,heard,'changing the chosen row keeps the ranking');
scale.setScaleNoteOverride(10,1);
assert(!snapshot().candidates.find(match=>match.scale==='Major').compatible,'requiring B flat is binding');
scale.setScaleNoteOverride(10,-1);
assert(!snapshot().candidates.find(match=>match.scale==='Mixolydian').compatible,'excluding B flat is binding');
scale.resetScaleNoteOverrides();
scale.setFinderTonic(5);
assert(snapshot().candidates.every(match=>match.tonic===5));
scale.setScaleFindingEnabled(false);
scale.setScaleFindingEnabled(true);
assert(!snapshot().canApply&&!snapshot().manualCandidate,'mode change removes live evidence and choice');
console.log('Scale Finding: shared Copy LED, immutable ranking and evidence changes pass');
