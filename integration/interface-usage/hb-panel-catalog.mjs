import './hb-chord-play.mjs';
import assert from 'node:assert/strict';
const {createSchwungPage}=await import('../dist/esm/renderer/schwung-page.js');
const {panelSpec,groupLabel}=await import('../dist/esm/renderer/panel-catalog.js');
const {portFor}=await import('../dist/esm/track/registry.js');
const {appState}=await import('../dist/esm/app/state.js');
const {seqState}=await import('../dist/esm/seq/state.js');
const chord=await import('../dist/esm/seq/chord-play.js');
const joint=await import('../dist/esm/seq/joint-panels.js');
const field=await import('../dist/esm/seq/field-play.js');
const {gridPage}=await import('../dist/esm/seq/grid.js');
const {settingsPage}=await import('../dist/esm/seq/hb-settings.js');
const {restoreJoint,setJointEnabled}=await import('../dist/esm/seq/joint-play.js');
seqState.sessionMode=false;restoreJoint(null);setJointEnabled(true);joint.resetJointPanels();field.setFieldEnabled(true);
const pages={'Normal Play':createSchwungPage(portFor(3),'midi_fx1',{harmonyMode:0}),'Motif Play':createSchwungPage(portFor(3),'midi_fx1',{harmonyMode:2}),'Chord Play':chord.chordPage(),'Joint Play':joint.jointPage(),'Grid Sequencer':gridPage(),'Field Play':field.fieldPage(),'HB Settings':settingsPage()};
const {fontWidth}=await import('../dist/esm/font/index.js');
for(const [mode,surface] of Object.entries(pages)){
 const groups=new Set(surface.ctl.pages.map(page=>panelSpec(mode,page).group));
 groups.delete('Core');
 const firstWords=new Set();
 for(const group of groups){
  const label=groupLabel(group,mode);
  const first=label.trim().split(/\s+/)[0].toLowerCase();
  assert(first && !firstWords.has(first),mode+' repeats a Settings prefix: '+label);
  firstWords.add(first);
  assert(fontWidth('* '+label)<=126,mode+' clips the selected group: '+label);
 }
 for(const page of surface.ctl.pages)assert(panelSpec(mode,page).known,mode+' missing catalog entry '+page.level);
 console.log('CATALOG',mode,JSON.stringify(Object.fromEntries([...new Set(surface.ctl.pages.map(page=>panelSpec(mode,page).group))].map(group=>[group,surface.ctl.pages.filter(page=>panelSpec(mode,page).group===group).length]))));
}
const normal=pages['Normal Play'];normal.goToPage(0);
assert.equal(groupLabel('Harmony & Timing','Joint Play'),'Timing & Harmony');
assert.equal(groupLabel('Harmony & Timing','Normal Play'),'Timing & Root');
const sequenceInputs=normal.ctl.pages.findIndex(page=>page.level==='sequence_inputs');assert(sequenceInputs>=0,'position inputs must be reachable for native and Remote UI LFO assignment');
normal.goToPage(sequenceInputs);
assert.equal(normal.keyAt(0),'sequence_input_1');assert.equal(normal.keyAt(1),'sequence_input_2');
assert.equal(normal.ctl.page.shortNames.sequence_input_1,'In 1');
assert.equal(normal.ctl.page.shortNames.sequence_input_2,'In 2');
const mapping=normal.ctl.hbNavigation.state().indices;
assert.deepEqual(mapping.map(index=>normal.ctl.pages[index].level),
 ['follower_play','follower_play_tools','sequence_inputs'],'open with Follower Play and keep the two position inputs together at the end');
normal.goToPage(0);
for(let role=0;role<4;role++)assert(pages['Joint Play'].ctl.pages.some(page=>page.level==='joint_source_position_'+role),'actor position selectors must survive shared page curation');
const pressure=normal.ctl.pages.findIndex(page=>page.level==='approach_pressure');assert(pressure>=0);
normal.goToPage(pressure);assert.equal(normal.keyAt(0),'approach_pressure_row');assert.equal(normal.keyAt(2),'approach_pressure_mode');
normal.ctl.commitEnum('approach_pressure_mode',3);
assert.equal(portFor(3).getParam('midi_fx1:approach_pressure_mode'),'3','inline pressure control writes the native numeric parameter');
normal.goToPage(0);
assert.deepEqual(normal.ctl.hbNavigation.state().indices.map(index=>normal.ctl.pages[index].level),['root','harmony_status','follower_touch','operations_9_16']);
const motif=pages['Motif Play'];motif.goToPage(0);motif.changePage(1);assert.equal(motif.ctl.page.level,'approach_bank_0','motif banks immediately follow Main');
for(const page of pages['Joint Play'].ctl.pages){
 const match=/^joint_(?:sources|source_expression|source_gestures|source_operations|source_automation|source_position|source_heads|preview|variation)_([0-3])$/.exec(page.level);
 if(match)assert.equal(panelSpec('Joint Play',page).group,['Root','Bass','Comp','Melody'][Number(match[1])]);
}
assert(pages['Joint Play'].ctl.pages.filter(page=>panelSpec('Joint Play',page).group==='Song Sections').length>=3);
const current=field.fieldPage();assert.equal(current.keyAt(0),'field_speed');
assert.deepEqual(current.ctl.pages.map(page=>page.level),['root','field_mapping','field_display','field_spread']);
const port=portFor(appState.activeTrack.index),write=port.setParam,writes=[];port.setParam=(key,value)=>{writes.push(key);return write(key,value);};
field.fieldMidi([176,71,4]);for(let count=0;count<10;count++)current.tick();
assert(writes.includes('midi_fx1:field_speed'),'actual Field knob edits speed');assert(!writes.includes('midi_fx1:master_transpose'));port.setParam=write;
assert.equal(panelSpec('Chord Play',{level:'cp_Conductor_follower_touch_more',keys:[]}).group,'Conductor Settings');
assert.equal(panelSpec('Normal Play',{level:'new_future_editor',keys:[]}).group,'Other Settings','new pages cannot silently inflate Core');
const settings=pages['HB Settings'];const usage=settings.ctl.pages.findIndex(page=>page.level==='interface_usage');assert(usage>=0);settings.goToPage(usage);
let clock=Date.now();Date.now=()=>clock;const flush=()=>{for(let i=0;i<8;i++){clock+=100;settings.tick();}};
assert.equal(settings.keyAt(0),'usage_enabled');settings.knobTurn(0,-1);flush();
const logging=await import('../dist/esm/app/interface-usage.js');assert.equal(logging.interactionLog.enabled,false,'real Usage control pauses logging');settings.knobTurn(0,1);flush();assert.equal(logging.interactionLog.enabled,true);
settings.knobTouch(1,true);assert.notEqual(logging.usageValue('usage_status'),'Save queued');appState.shiftHeld=true;settings.knobTouch(1,true);assert.equal(logging.usageValue('usage_status'),'Save queued');appState.shiftHeld=false;
console.log('Panel catalog: Field controls, actor grouping, bounded Core order and actual Usage controls pass');

const display=await import('../dist/esm/app/interface-usage.js');
settings.goToPage(0);
assert.equal(settings.keyAt(4),'ui_primary_font');
assert.equal(display.fontValue(),'Mixed');
settings.knobTurn(4,1);flush();
assert.equal(display.fontValue(),'Block','K5 chooses block lettering');
const fontWrites=[];
globalThis.host_write_file=(name,value)=>fontWrites.push([name,value]);
globalThis.host_read_file=()=>fontWrites.at(-1)?.[1];
clock+=5000;seqState.playing=true;display.saveFontWhenIdle();assert.equal(fontWrites.length,0);
seqState.playing=false;display.saveFontWhenIdle();assert.equal(fontWrites.length,1);
assert.equal(fontWrites[0][1],'Block');
settings.knobTurn(4,-1);flush();assert.equal(display.fontValue(),'Mixed');
display.initFont();assert.equal(display.fontValue(),'Block','local font survives restart');
console.log('HB Settings K5, idle font persistence and reload pass');
