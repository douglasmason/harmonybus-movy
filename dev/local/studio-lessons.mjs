// The lessons observe the real surface. They never synthesize input or load a session.
const control=name=>`button[aria-label="${name}"]`;
const normal={title:'Choose Normal Play',hint:'Use Play mode to put the selected track across the pad grid.',target:'#play-mode',ready:s=>s.mode==='Normal Play'};
const follow={title:'Listen for accompaniment',hint:'Set Comp source to Follow melody. Each melody pad will also trigger backing chords.',target:'#comp-source',ready:s=>s.compSource===0};
const starter={title:'Find the four chords',hint:'Tap Load I–V–vi–IV. Your work stays in Previous sessions. Skip to use this session.',target:'#session-starter',ready:s=>s.starter};
const needsPlayback=s=>!s.playing||!s.audio;
const listen={title:'Start the loop',done:'The loop is playing',play:needsPlayback,target:'#just-play',ready:s=>s.playing&&s.audio,
 hint:s=>s.playing&&s.audio?'Listen for Track 1, the conductor. Tap Next to count the changes.':'Tap Just play to hear your session. Track 1 conducts the chord changes.'};
const stop={title:'Stop the loop',done:'The clock is stopped',target:control('Play / Stop'),ready:s=>!s.playing,
 hint:s=>s.playing?'Tap Play / Stop to stop the clock. You can still play the pads.':'You can still play the pads when the loop is stopped. Tap Next to finish.'};
const sound={title:'Enable audio',hint:'Turn on browser audio so you can hear the pads with the clock stopped.',target:'#audio',ready:s=>s.audio};
const pad=(number,title,hint)=>({title,hint,target:control('Pad '+number),event:'Pad '+number});

export const harmonyBusLessons=[
 {id:'loop',title:'Hear the loop',summary:'Count four bars of I–V–vi–IV.',setup:[starter],steps:[
  listen,
  {title:'Count four beats per chord',play:needsPlayback,hint:'In C, I–V–vi–IV means C, G, Am, F. Count “1 2 3 4” on each. Tap Next when C comes back.'},
  stop
 ],finish:'The conductor sets the harmony. Try the melody lesson to play over those four chords.'},
 {id:'melody',title:'Add a melody',summary:'Play three notes with backing chords.',setup:[
  starter,normal,listen,
  {title:'Select Track 4',hint:'Tap the fourth track button in the first bank. Track 4 plays melody while Track 1 conducts.',target:control('Track 4'),ready:s=>s.track===4},
  follow
 ],steps:[
  pad(1,'Start on 1','Tap the bottom-left pad on beat one. Listen for Track 3 playing a chord under Track 4’s melody.'),
  pad(3,'Climb to 3','Tap the third pad from the left on the bottom row. In C major, this moves from C to E.'),
  pad(5,'Land on 5','Hold the fifth pad on the bottom row for two beats. Leave a little silence before repeating.')
 ],finish:'Repeat 1, 3, 5 over each chord. Try the same notes with a different rhythm.'},
 {id:'joint',title:'Play both parts',summary:'Use one hand for harmony and the other for melody.',setup:[
  stop,sound,
  {title:'Choose Joint Play',hint:'In Play mode, pick Joint Play to split the grid between harmony and melody.',target:'#play-mode',ready:s=>s.mode==='Joint Play'},
  follow
 ],steps:[
  pad(1,'Set the harmony','Tap the bottom-left pad. The lower two rows choose the root of the chord.'),
  pad(17,'Answer with a melody','Tap the leftmost pad in the second row from the top. This row plays melody targets.'),
  pad(25,'Approach the note','Tap the top-left arrow pad. An approach note leads your ear toward the target below.'),
  pad(17,'Resolve to the target','Tap the pad just below the arrow to finish the phrase. Hear how the tension settles.')
 ],finish:'Move both hands one column to the right and try the same pattern again.'},
 {id:'dials',title:'Turn the dials',summary:'Try a knob, the jog dial and Volume.',setup:[normal],steps:[
  {title:'Turn Knob 1',hint:'Drag the first knob a little, then turn it back. The display shows what the knob controls on this page.',target:control('Knob 1'),event:'turned:Knob 1'},
  {title:'Turn the jog dial',hint:'Drag Jog beside the display. Watch the page change and check the new knob labels.',target:control('Jog'),event:'turned:Jog'},
  {title:'Turn Volume',hint:'Drag Volume gently to set the listening level. Hold a track while turning to mix just that track.',target:control('Volume'),event:'turned:Volume'}
 ],finish:'The eight knobs follow the display. Check the label before changing a value.'}
];

/** Only progress is stored, separately from musical sessions. No lesson starts on reload. */
export function mountLessons({strip,menu,action,focus,lessons=harmonyBusLessons}){
 const element=(tag,style,text)=>{
  const node=document.createElement(tag);
  if(style)node.className=style;
  if(text)node.textContent=text;
  return node;
 };
 const key=id=>'harmonybus.move.lessons.v1.'+id;
 const progress=new Map(lessons.map(lesson=>{
  let saved=0;
  try{saved=Number(localStorage.getItem(key(lesson.id)));}catch{}
  return [lesson,Number.isInteger(saved)&&saved>=0&&saved<=lesson.steps.length?saved:0];
 }));
 let state={},lesson=null,index=0,current=null;
 const skipped=new Set();
 const copy=element('div','lesson-copy'),controls=element('div','lesson-controls');
 const count=element('small','lesson-progress'),title=element('strong','lesson-title'),hint=element('span','lesson-hint');
 copy.setAttribute('role','status');copy.setAttribute('aria-atomic','true');
 copy.append(count,title,hint);
 strip.replaceChildren(copy,controls);strip.hidden=true;
 function button(name,label,handler){
  const node=element('button','',label);node.type='button';node.dataset.lesson=name;
  node.onclick=handler;controls.append(node);return node;
 }
 const back=button('back','Back',()=>{if(index>0)go(index-1);});
 const play=button('play','Just play',()=>action('just-play'));
 const next=button('next','Next',()=>{
  if(!current)return end();
  if(lesson.setup?.includes(current)){skipped.add(current);render();}
  else go(index+1);
 });
 const exit=button('exit','Exit',end);
 const entries=new Map();
 function updateChoice(item){
  const position=progress.get(item);
  entries.get(item).textContent=position===item.steps.length?'Replay':position?`Resume · ${position+1}/${item.steps.length}`:'Start';
 }
 menu.replaceChildren();
 lessons.forEach((item,number)=>{
  const choice=element('button','lesson-choice'),status=element('small');
  choice.type='button';
  choice.append(element('strong','',`${number+1}. ${item.title}`),element('span','',item.summary),status);
  entries.set(item,status);updateChoice(item);
  choice.onclick=()=>{
   action('close');lesson=item;skipped.clear();
   const position=progress.get(item);go(position===item.steps.length?0:position);
  };
  menu.append(choice);
 });
 function go(position){
  index=position;progress.set(lesson,index);
  try{localStorage.setItem(key(lesson.id),String(index));}catch{}
  updateChoice(lesson);render();
 }
 // Recheck setup when resuming, even after a reload or a change of session.
 function step(){
  if(!lesson||index>=lesson.steps.length)return null;
  return lesson.setup?.find(check=>!skipped.has(check)&&!check.ready(state))??lesson.steps[index];
 }
 function render(){
  current=step();strip.hidden=false;
  const setup=lesson.setup?.includes(current),ready=current?.ready?.(state);
  count.textContent=lesson.title+' · '+(!current?'Complete':setup?'Set up':`${index+1} of ${lesson.steps.length}`);
  title.textContent=(ready&&current.done)||current?.title||'Try it again';
  hint.textContent=typeof current?.hint==='function'?current.hint(state):current?.hint??lesson.finish;
  back.disabled=index===0;
  play.hidden=!current?.play?.(state);
  exit.hidden=!current;
  next.textContent=!current?'Done':current.event||(current.ready&&!ready)?'Skip':'Next';
  focus(ready?null:current?.target??null);
 }
 function end(){
  lesson=current=null;strip.hidden=true;focus(null);
 }
 return {
  update(snapshot){
   const previous=state;state=snapshot;
   if(!current)return;
   if(step()!==current)return render();
   if(current.ready?.(state)&&!current.ready(previous))return go(index+1);
   if((current.ready?.(previous)&&!current.ready(state))||current.play?.(state)!==current.play?.(previous))render();
  },
  event(name){if(name&&current?.event===name)go(index+1);},
  context:()=>({lesson:lesson?.title??'',step:current?title.textContent:lesson?'Complete':''}),
  active:()=>!!lesson,end
 };
}
