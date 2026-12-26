// Small shared interface for lesson progress, contextual questions and reports.
// Adapters supply a bounded screen summary, never a project or the page DOM.
import {mountLessons} from './studio-lessons.mjs';
import {mountAsk} from './studio-ask.mjs';
import {mountFeedback} from './studio-feedback.mjs';

export function mountStudioKit({context,play,held,showSurface}){
 const find=id=>document.getElementById(id);
 const dialog=find('coach-dialog'),strip=find('lesson-strip');
 const close=()=>dialog.close();
 const action=name=>name==='close'?close():name==='just-play'?play():undefined;
 let target=null;
 function focus(selector){
  target?.classList.remove('lesson-target');
  target=selector?document.querySelector(selector):null;
  if(!target)return;
  if(!target.getClientRects().length)showSurface();
  target.classList.add('lesson-target');
  requestAnimationFrame(()=>{
   if(!target||held())return;
   const rect=target.getBoundingClientRect();
   if(rect.top<0||rect.bottom>innerHeight)target.scrollIntoView({block:'nearest'});
  });
 }
 const lessons=mountLessons({strip,menu:find('coach-lessons'),action,focus});
 const getContext=()=>({...context(),...lessons.context()});
 const refresh={ask:mountAsk(find('coach-ask'),getContext),feedback:mountFeedback(find('coach-feedback'),getContext)};
 find('coach-close').onclick=close;
 for(const button of document.querySelectorAll('[data-guide]'))button.onclick=()=>{
  const kind=button.dataset.guide;
  find('coach-title').textContent=button.textContent;
  for(const panel of dialog.querySelectorAll('.coach-panel'))panel.hidden=panel.id!=='coach-'+kind;
  dialog.showModal();dialog.scrollTop=0;
  refresh[kind]?.();
 };
 return lessons;
}
