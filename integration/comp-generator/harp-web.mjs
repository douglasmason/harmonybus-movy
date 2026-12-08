/** A Schmitt threshold on each side of a string boundary allows intentional
 * reversals without alternating notes on stationary touch jitter. */
export function stringAt(position,previous){
 const x=Math.max(0,Math.min(15.9999,position));
 if(previous!==null&&x>=previous-.16&&x<previous+1.16)return previous;
 return Math.floor(x);
}
const pitchNames=['C','D♭','D','E♭','E','F','G♭','G','A♭','A','B♭','B'];
export function mountHarp({root,api}){
 root.innerHTML=`<style>:host{display:block}header{display:flex;gap:12px;align-items:center;flex-wrap:wrap}button,select{font:inherit;color:inherit;background:var(--ui-control,#282a2b);padding:.55em;border:1px solid #67726b;border-radius:5px}.harp{display:grid;grid-template-columns:repeat(16,minmax(0,1fr));height:clamp(180px,32vh,320px);touch-action:none;user-select:none;background:#14201d;border-radius:8px;overflow:hidden;margin-block:12px}.string{display:flex;align-items:end;justify-content:center;position:relative;color:#d7dcd8;font:12px system-ui;padding-bottom:8px}.string:before{content:"";position:absolute;top:8px;bottom:28px;width:2px;background:#9eaa9f;transition:background .24s,box-shadow .24s}.string.ring:before{background:#5ec6ed;box-shadow:0 0 6px #2197c0}.string.touch:before{background:#78ffa0;box-shadow:0 0 8px #4fe88c}.string.tail:before{animation:fade .55s ease-out}@keyframes fade{from{background:#56b7e8;transform:translateX(1px)}to{background:#9eaa9f}}.harp[aria-disabled=true]{opacity:.5}@media(max-width:560px){.string{font-size:10px}}</style>
 <header><label>Follower <select><option>Bass</option><option>Comp</option><option>Melody</option></select></label><button type="button" hidden>Use Chord Strings</button></header>
 <p role="status">Waiting for follower.</p><div class="harp" role="group" aria-label="Chord strings" aria-disabled="true"></div>
 <small>Brush across strings. Crossed notes ring until you lift that finger. The last touched string is green.</small>`;
 const surface=root.querySelector('.harp'),status=root.querySelector('[role=status]'),choose=root.querySelector('button'),actor=root.querySelector('select');
 const cells=Array.from({length:16},()=>{const cell=document.createElement('span');cell.className='string';surface.append(cell);return cell;});
 const prefix=Math.random().toString(36).slice(2,12),fingers=new Map();
 let counter=0,track=-1,ready=false,active=false,timer=0,revision=0,busy=false;
 const command=(target,message)=>api.send('harp '+target+' '+message);
 function paint(){
  for(let index=0;index<cells.length;index++){
   let touched=false,ring=false;for(const finger of fingers.values()){
    touched||=finger.last===index;ring||=finger.strings.has(index);
   }
   const cell=cells[index],was=cell.classList.contains('ring');
   cell.classList.toggle('touch',touched);cell.classList.toggle('ring',ring);
   if(ring||was)cell.classList.toggle('tail',was&&!ring);
  }
 }
 function end(pointer){
  const finger=fingers.get(pointer);if(!finger)return;
  command(finger.track,'off '+finger.id);fingers.delete(pointer);paint();
 }
 function release(){for(const pointer of [...fingers.keys()])end(pointer);}
 function show(ui){
  if(!ui||!ui.ready||!Number.isInteger(ui.track)){release();track=-1;ready=false;status.textContent='Waiting for follower.';}
  else{
   if(ui.track!==track)release();
   track=ui.track;actor.value=ui.actor;
   const value=ui.harp??'',parts=value.split(','),pitches=parts.slice(1).map(Number);
   ready=parts[0]==='hs1'&&pitches.length===16&&parts.slice(1).every(p=>/^\d+$/.test(p)&&Number(p)<128);
   if(!ready)release();
   choose.hidden=value!=='choose'&&value!=='layered';
   const messages={choose:'Use Chord Strings selects manual playback and turns off automatic chord, arp and rhythm gates. Undo restores your settings.',follower:'Select a follower track.',layered:'Use Chord Strings turns off the current automatic articulation. Undo restores it. A latched operation can still override playback.',waiting:'Play a conductor chord to tune the strings.'};
   status.textContent=ready?'Track '+(track+1)+' · '+pitches.slice(0,4).map(pitch=>pitchNames[pitch%12]).join('  '):messages[value]??'Reading chord voicing…';
   cells.forEach((cell,index)=>{const pitch=pitches[index];cell.textContent=ready?pitchNames[pitch%12]+(Math.floor(pitch/12)-1):'';});
  }
  if(track<0)choose.hidden=true;
  surface.setAttribute('aria-disabled',String(!ready));
 }
 async function refresh(){
  if(!active||busy)return;busy=true;const epoch=revision;
  try{
   if(track>=0)command(track,'watch');
   for(const finger of fingers.values())command(finger.track,'hold '+finger.id);
   const data=await api.read();if(epoch!==revision||!active)return;
   const ui=typeof data?.ui==='string'?JSON.parse(data.ui):data?.ui;
   show(ui);
  }catch{if(active&&epoch===revision)show(null);}
  finally{busy=false;}
 }
 choose.onclick=()=>{if(active&&track>=0)command(track,'choose');};
 actor.onchange=()=>{release();ready=false;api.send('actor '+actor.value);};
 function sample(event,down){
  const rect=surface.getBoundingClientRect();if(!rect.width)return;
  let finger=fingers.get(event.pointerId);
  if(down){
   if(!active||!ready||finger||fingers.size>=8)return;
   finger={track,id:prefix+'_'+(++counter),last:null,strings:new Set(),velocity:0};
   fingers.set(event.pointerId,finger);surface.setPointerCapture(event.pointerId);
  }else if(!finger)return;
  const string=stringAt(16*(event.clientX-rect.left)/rect.width,finger.last);
  const velocity=event.type==='pointerup'?finger.velocity:event.pressure>0&&event.pointerType!=='mouse'?Math.max(1,Math.round(event.pressure*127)):96;
  if(finger.last===string&&velocity===finger.velocity)return;
  const step=string>=(finger.last??string)?1:-1;
  for(let crossed=finger.last??string;;crossed+=step){finger.strings.add(crossed);if(crossed===string)break;}
  command(finger.track,(down?'down ':'move ')+finger.id+' '+string+' '+velocity);
  finger.last=string;finger.velocity=velocity;paint();
 }
 surface.onpointerdown=event=>{if(event.button===0)sample(event,true);};
 surface.onpointermove=event=>{
  if(!fingers.has(event.pointerId))return;
  const history=event.getCoalescedEvents?.()??[];
  // The endpoint still matters on browsers returning an empty sample list.
  for(const point of history)sample(point,false);
  sample(event,false);
 };
 surface.onpointerup=event=>{if(fingers.has(event.pointerId))sample(event,false);end(event.pointerId);};
 surface.onpointercancel=surface.onlostpointercapture=event=>end(event.pointerId);
 const hide=()=>{if(document.hidden)release();};
 window.addEventListener('blur',release);window.addEventListener('pagehide',release);document.addEventListener('visibilitychange',hide);
 return {release,isHeld:()=>fingers.size>0,
  resume(){if(active)return;active=true;revision++;refresh();timer=setInterval(refresh,220);},
  suspend(){release();active=false;ready=false;track=-1;revision++;clearInterval(timer);},
  dispose(){this.suspend();window.removeEventListener('blur',release);window.removeEventListener('pagehide',release);document.removeEventListener('visibilitychange',hide);}
 };
}
