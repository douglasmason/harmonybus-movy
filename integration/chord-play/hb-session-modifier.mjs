// Boot the production router with the existing instrument/engine fixture.
import './hb-chord-pad-feedback.mjs';
import assert from 'node:assert/strict';
const {appState,VIEW_KNOBS,VIEW_MAIN_PARAMS}=await import('../dist/esm/app/state.js');
const {seqState}=await import('../dist/esm/seq/state.js');
const {CC_MUTE}=await import('../dist/esm/seq/constants.js');
const buttons=await import('../dist/esm/seq/router-buttons.js');
const chord=await import('../dist/esm/seq/chord-play.js');
const {keyboardState}=await import('../dist/esm/keyboard/state.js');
const {selectTrack}=await import('../dist/esm/track/focus.js');
const {isSoloed,resetTrackMutes}=await import('../dist/esm/mixer/track-mutes.js');
const {closeParamPage,paramPageActive}=await import('../dist/esm/seq/param-page.js');
const {openLeaveModal,closeLeaveModal}=await import('../dist/esm/app/leave-modal.js');
const {resetHeldInput}=await import('../dist/esm/app/input-reset.js');
const midi=globalThis.onMidiMessageInternal;
let now=2000000;Date.now=()=>now;
const cc=(key,value)=>midi([176,key,value]);
const click=key=>{cc(key,127);cc(key,0);};
const tapSession=()=>{now+=450;click(50);};
const doubleSession=()=>{tapSession();now+=100;click(50);};
const setup=()=>{
 if(paramPageActive())closeParamPage();
 buttons.resetInputModeSelector();resetTrackMutes();
 seqState.sessionMode=false;appState.currentView=VIEW_KNOBS;appState.focusGroup=0;
 selectTrack(3);chord.setChordEnabled(true);
 now+=1000;
};
setup();
cc(50,127);assert(appState.shiftHeld);assert(!buttons.inputModeSelectorOpen(),'press leaves the current panel in place');
cc(50,0);assert(!appState.shiftHeld);assert(buttons.inputModeSelectorOpen(),'clean release opens the chooser');
click(51);

// The shared controller receives the same shifted jog click, not a chooser click.
const page=chord.chordPage();
const start=page.pageIndex;
cc(MoveShift,127);click(MoveMainButton);cc(MoveShift,0);
const expectedPicker=page.ctl.pickerOpen;
assert(expectedPicker,'physical Shift+jog click opens the picker');
click(51);page.goToPage(start);
cc(50,127);midi([144,9,127]);click(MoveMainButton);midi([128,9,0]);cc(50,0);
assert.equal(page.ctl.pickerOpen,expectedPicker,'Session+jog click opens the same picker');
assert(!buttons.inputModeSelectorOpen());click(51);
page.goToPage(0);cc(MoveShift,127);cc(14,1);cc(MoveShift,0);const shiftedPage=page.pageIndex;
page.goToPage(0);cc(50,127);cc(14,1);cc(50,0);
assert.equal(page.pageIndex,shiftedPage,'Session+jog turn follows the physical Shift turn');
assert(!buttons.inputModeSelectorOpen());

// Octave buttons use the same existing action, even when Session releases first.
keyboardState.layout=0;const octave=keyboardState.octave[3];
cc(MoveShift,127);click(55);cc(MoveShift,0);const shiftedLayout=keyboardState.layout,shiftedOctave=keyboardState.octave[3];
keyboardState.layout=0;keyboardState.octave[3]=octave;
cc(50,127);cc(55,127);cc(50,0);cc(55,0);
assert.equal(keyboardState.layout,shiftedLayout);assert.equal(keyboardState.octave[3],shiftedOctave);
assert(!buttons.inputModeSelectorOpen());assert(!appState.shiftHeld);

// Track buttons retain their existing selection and solo behavior.
setup();cc(50,127);click(42);cc(50,0);
assert.equal(appState.activeTrack.index,1);assert(!buttons.inputModeSelectorOpen());
setup();cc(50,127);cc(42,127);now+=500;cc(50,0);cc(42,0);
assert.equal(appState.activeTrack.index,3,'a held track peek still returns after Session releases');
setup();seqState.sessionMode=true;cc(50,127);cc(CC_MUTE,127);click(42);cc(50,0);cc(CC_MUTE,0);
assert(isSoloed(1),'Session+Mute+track solos the requested track');
assert.equal(appState.activeTrack.index,3);assert(!buttons.inputModeSelectorOpen());

// Both Shift sources survive either release order; the explicit Clips shortcut remains.
setup();cc(50,127);cc(MoveShift,127);cc(50,0);assert(appState.shiftHeld);cc(MoveShift,0);assert(!appState.shiftHeld);
cc(MoveShift,127);cc(50,127);assert(seqState.sessionMode);cc(MoveShift,0);assert(appState.shiftHeld);cc(50,0);assert(!appState.shiftHeld);
assert(!buttons.inputModeSelectorOpen());

// A second press can become a modifier instead of completing a double tap.
setup();tapSession();now+=100;cc(50,127);cc(14,1);cc(50,0);
assert.equal(buttons.sessionPlayMode(),6);assert(!buttons.inputModeSelectorOpen());
// Touch activity, repeats, long holds and ordinary intervening gestures are not double taps.
setup();cc(50,127);cc(50,127);now+=400;cc(50,0);assert(!buttons.inputModeSelectorOpen());
cc(50,127);midi([144,9,127]);midi([144,9,0]);cc(50,0);assert(!buttons.inputModeSelectorOpen());
tapSession();click(55);now+=100;click(50);assert.equal(buttons.sessionPlayMode(),6);

// Releases and reset still clear the modifier while an overlay owns the input.
setup();cc(50,127);openLeaveModal();cc(50,0);assert(!appState.shiftHeld);closeLeaveModal();
setup();cc(50,127);resetHeldInput(false);cc(50,0);assert(!appState.shiftHeld);assert(!buttons.inputModeSelectorOpen());

// The selected Chord panel and global parameter view survive a Clips round trip.
setup();const before=chord.chordPage();before.goToPage(2);const title=before.ctl.page.name;
doubleSession();assert(seqState.sessionMode);doubleSession();assert.equal(buttons.sessionPlayMode(),6);
assert.equal(chord.chordPage().ctl.page.name,title);
cc(50,127);midi([144,24,127]);midi([128,24,0]);cc(50,0);
assert.equal(appState.currentView,VIEW_MAIN_PARAMS,'Session provides shifted step shortcuts too');
doubleSession();doubleSession();assert.equal(appState.currentView,VIEW_MAIN_PARAMS);
click(51);assert.equal(buttons.sessionPlayMode(),6);
console.log('Session modifier: production jog, track, octave, step, release order, overlays, reset and panel return pass');

const jointPanels=await import('../dist/esm/seq/joint-panels.js');
const grid=await import('../dist/esm/seq/grid.js');
const settings=await import('../dist/esm/seq/hb-settings.js');
const {schwungPageFor}=await import('../dist/esm/renderer/schwung-grid.js');
function chooseMode(mode){
 tapSession();assert(buttons.inputModeSelectorOpen(),'chooser for '+mode);
 const distance=mode-buttons.inputModeSelectorChoice();
 for(let step=0;step<Math.abs(distance);step++)cc(14,distance<0?127:1);
 click(MoveMainButton);
 assert.equal(buttons.sessionPlayMode(),mode,'selected mode '+mode);
}
function shiftedClick(modifier){
 now+=450;
 cc(modifier,127);click(MoveMainButton);cc(modifier,0);
 assert(!buttons.inputModeSelectorOpen()&&!appState.shiftHeld);
}
function checkJumpRow(surface,mode,group,row){
 const ctl=surface.ctl,nav=ctl.hbNavigation;
 const actor=['Root','Bass','Comp','Melody'].indexOf(group);
 const levels=mode==='Joint Play'&&actor>=0
  ? ['source_operations','source_automation','source_position','source_heads','sources','rhythm'].map(name=>'joint_'+name+'_'+actor)
  : mode==='Chord Play'&&group==='Comp'
   ? ['rhythm_generate','motif_global','motion_operation','motion_timing','motion_conditions','operation_details'].map(name=>'cp_Comp_'+name)
   : null;
 if(!levels)return;
 const before=nav.state(),origin=surface.pageIndex;
 shiftedClick(MoveShift);
 assert(ctl.pickerOpen);assert.equal(ctl.pickerIndex,0);
 assert.deepEqual(ctl.pickerEntries.map(entry=>ctl.pages[entry.index].level),levels);
 cc(14,127);assert(!nav.canMove(-1));
 for(const level of levels)cc(14,1);
 assert.equal(ctl.pickerIndex,levels.length-1);assert(!nav.canMove(1));
 appState.dirty=false;
 click(51);
 assert(appState.dirty,'cancel repaints the Settings list');
 assert(!ctl.pickerOpen);assert.deepEqual(nav.state(),before,'cancel retains group and highlighted row');
 assert.equal(surface.pageIndex,origin);
 for(const [position,level] of levels.entries()){
  shiftedClick(position%2?MoveShift:50);
  assert(ctl.pickerOpen);assert.equal(ctl.pickerIndex,0);
  for(let step=0;step<position;step++)cc(14,1);
  click(MoveMainButton);assert(!ctl.pickerOpen&&!nav.isMenu());
  assert.equal(nav.state().category,group);
  assert.equal(ctl.page.level,level,mode+' '+group+' jump');
  assert(nav.state().indices.indexOf(surface.pageIndex)>position,'fewer turns than ordinary entry');
  click(51);assert(nav.isMenu());assert.equal(nav.state().choice,row);
 }
 click(51);assert(!nav.isMenu());assert.equal(nav.state().category,'Core');
 assert.equal(surface.pageIndex,before.coreReturnIndex,'Back restores the original playing panel');
 for(let step=0;step<=row;step++)cc(14,1);
}
function walkGroups(surface,name){
 surface.goToPage(0);
 const nav=surface.ctl.hbNavigation;
 const {indices:core,groups,mode}=nav.state();
 assert.equal(mode,name);assert(core.length&&groups.length);
 for(const index of core){assert.equal(surface.pageIndex,index,name+' core');cc(14,1);}
 for(const [row,group] of groups.entries()){
  assert(nav.isMenu(),name+' menu '+group);assert.equal(nav.state().choice,row);
  checkJumpRow(surface,name,group,row);
  click(MoveMainButton);assert(!nav.isMenu());assert.equal(nav.state().category,group);
  cc(14,127);assert(nav.isMenu(),name+' left '+group);assert.equal(nav.state().choice,row);
  click(MoveMainButton);
  for(const index of nav.state().indices){assert.equal(surface.pageIndex,index,name+' '+group);cc(14,1);}
  assert(nav.isMenu(),name+' right '+group);assert.equal(nav.state().choice,row);
  cc(14,1);
 }
 assert.equal(nav.state().choice,groups.length-1);
 for(let row=groups.length-1;row>=0;row--){assert.equal(nav.state().choice,row);cc(14,127);}
 for(const index of [...core].reverse()){assert(!nav.isMenu());assert.equal(surface.pageIndex,index,name+' reverse');if(index!==core[0])cc(14,127);}
 console.log('Move jog',name,core.length,groups.length);
}
// A track change while browsing must preserve both the active group and the cursor.
setup();
const original=chord.chordPage();
original.goToPage(0);
const {indices:core,groups}=original.ctl.hbNavigation.state();
for(const index of core)cc(14,1);
for(let step=0;step<groups.indexOf('Comp');step++)cc(14,1);
click(MoveMainButton);click(51);cc(14,1);
function assertMelodyHighlighted(){
 const {menu,category,choice,groups}=chord.chordPage().ctl.hbNavigation.state();
 assert(menu);assert.equal(category,'Comp');
 assert.equal(groups[choice],'Melody Mapping','Map Melody stays highlighted until clicked');
}
assertMelodyHighlighted();
cc(50,127);click(42);cc(50,0);
assert.equal(appState.activeTrack.index,1);
assertMelodyHighlighted();
click(MoveMainButton);
assert.equal(chord.chordPage().ctl.hbNavigation.state().category,'Melody Mapping');
assert.equal(chord.chordPage().ctl.page.level,'cp_Melody_follower_source');
// Global Sections still opens on the short row and on ordinary panels.
click(51);
const melody=chord.chordPage();
shiftedClick(MoveShift);
assert(melody.ctl.pickerEntries.length>6&&melody.ctl.pickerOpen);
click(51);cc(14,127);
shiftedClick(50);cc(14,1);
assert(melody.ctl.pickerOpen);assert.equal(melody.ctl.pickerEntries.length,6);
for(const trackButton of [40,42]){
 cc(50,127);click(trackButton);cc(50,0);
 assert.equal(appState.activeTrack.index,43-trackButton);
 const current=chord.chordPage(),state=current.ctl.hbNavigation.state();
 assert(!current.ctl.pickerOpen&&state.menu,'switching owner cancels the shortcut');
 assert.equal(state.category,'Melody Mapping');
 assert.equal(state.groups[state.choice],'Comp');
}
click(MoveMainButton);assert.equal(chord.chordPage().ctl.page.level,'cp_Comp_chord_forms');
shiftedClick(50);
assert(chord.chordPage().ctl.pickerOpen&&chord.chordPage().ctl.pickerEntries.length>6);
click(51);

setup();walkGroups(chord.chordPage(),'Chord Play');
chooseMode(3);walkGroups(jointPanels.jointPage(),'Joint Play');
chooseMode(2);walkGroups(schwungPageFor(appState.activeTrack.index,'midi_fx1'),'Motif Play');
chooseMode(1);walkGroups(schwungPageFor(appState.activeTrack.index,'midi_fx1'),'Normal Play');
chooseMode(4);if(grid.gridOverview())cc(14,4);
walkGroups(grid.gridPage(),'Grid Sequencer');
cc(14,127);assert(grid.gridOverview());
chooseMode(5);
const field=await import('../dist/esm/seq/field-play.js');
const terrain=field.fieldPage();terrain.goToPage(0);
assert(!terrain.ctl.hbNavigation.active(),'Field terrain has no category list');
for(let index=1;index<terrain.pageCount;index++){cc(14,1);assert.equal(terrain.pageIndex,index);}
for(let index=terrain.pageCount-2;index>=0;index--){cc(14,127);assert.equal(terrain.pageIndex,index);}
chooseMode(7);walkGroups(settings.settingsPage(),'HB Settings');

const fontControl=await import('../dist/esm/app/interface-usage.js');
assert.equal(settings.settingsPage().keyAt(4),'ui_primary_font');
midi([144,4,127]);cc(75,1);midi([128,4,0]);assert.equal(fontControl.fontValue(),'Block','Settings owns K5');
midi([144,4,127]);cc(75,127);midi([128,4,0]);
for(let frame=0;frame<8;frame++){now+=100;settings.tickSettings();}
assert.equal(fontControl.fontValue(),'Mixed');
