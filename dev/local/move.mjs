import {readDeviceCapabilities,formatDeviceCapabilities,discoverPageCompanion} from './move-device.mjs';
import {createMoveDiagnostics} from './move-diagnostics.mjs';
import {controls,mountMoveSurface} from './build/move-surface.mjs';
import {mountMoveInput} from './move-input.mjs';
import {mountSessions} from './session-ui.mjs';
import {createMoveConnection} from './move-connection.mjs';
import {mountMoveWorkspace} from './move-workspace.mjs';
import {mountScaleFinderUI} from './scale-finder-ui.mjs';

import {mountStudioKit} from './studio-kit.mjs';

const params=new URLSearchParams(location.search);
const preferences='harmonybus.move.style.v1';
function setStyle(style){
 document.body.dataset.surface=style;
 for(const button of document.querySelectorAll('[data-style]'))button.setAttribute('aria-pressed',String(button.dataset.style===style));
}
let style='device';
try{if(localStorage.getItem(preferences)==='studio')style='studio';}catch{}
setStyle(params.get('style')==='studio'||params.has('view')||params.get('engine')==='move'?'studio':style);
for(const button of document.querySelectorAll('[data-style]'))button.onclick=()=>{
 setStyle(button.dataset.style);
 try{localStorage.setItem(preferences,button.dataset.style);}catch{}
};
const errorBox=document.querySelector('#error'),feedback=document.querySelector('#feedback');
const moveOnly=new URLSearchParams(location.search).get('engine')==='move';
const directLink=document.querySelector('#move-direct'),directURL=new URL(location.href);
directURL.searchParams.set('engine','move');directLink.href=directURL.href;directLink.hidden=moveOnly;
try{
 let browser=null,startupError=null;
 try{if(!moveOnly){const {openBrowserConnection}=await import('/wasm/full/joint-transport.mjs');browser=await openBrowserConnection({surface:'move'});}}
 catch(error){startupError=error;}
 directLink.hidden=true;
 const {socket,audio,sessions,metadata}=browser??{};
 const diagnostics=createMoveDiagnostics({build:audio?.build,startupEngine:moveOnly?'move':'browser',pageProtocol:location.protocol,secureContext:isSecureContext,eventSourceAvailable:typeof EventSource!=='undefined',webSocketAvailable:typeof WebSocket!=='undefined'});
 if(startupError)diagnostics.event('browser-startup-failed');
 const reportStatus=document.querySelector('#move-report-status');
 document.querySelector('#move-report').onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify(diagnostics.snapshot(),null,2)],{type:'application/json'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download='hb-movy-connection-report.json';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
  reportStatus.textContent='Report download requested. Check Downloads / Files. No device request was made.';
 };
 let connection,sessionUI,workspace,workspaceAvailable=true;
 const send=message=>connection?.send(message);
 let lessons,lastControl='',starter=false;
 const monitor=document.querySelector('#monitor-level');
 const volume=level=>{
  monitor.value=level;
  const dial=document.querySelector('[data-kind=encoder][data-index="79"]');
  dial.dataset.angle=String(-140+280*level);
  dial.style.setProperty('--turn',dial.dataset.angle+'deg');
  dial.dataset.level=Math.round(level*100)+'%';
 };
 const inputs=mountMoveInput({controls,send,
  onAction:name=>{lastControl=name;lessons?.event(name);},
  onVolume:delta=>{
   if(!audio||!isBrowser())return false;
   monitor.value=String(audio.master+delta*.015);
   monitor.dispatchEvent(new Event('input'));
   return true;
  },releaseOthers:()=>workspace?.release(),othersHeld:()=>workspace?.isHeld()??false,padExpression:(...args)=>workspace?.padGesture(...args)??false}),surface=mountMoveSurface(inputs);
 const audioButton=document.querySelector('#audio'),audioStatus=document.querySelector('#audio-status');
 const compSource=document.querySelector('#comp-source');
 const playMode=document.querySelector('#play-mode');
 let currentMode=null,modeNames='',lastTrack=-1;
 const engineSelector=document.querySelector('#engine'),address=document.querySelector('#move-address');
 const connect=document.querySelector('#move-connect'),disconnect=document.querySelector('#move-disconnect');
 const transportEnabled=document.querySelector('#move-transport-enabled'),pairingKey=document.querySelector('#move-pairing-key'),transportStatus=document.querySelector('#move-transport-status');
 const observedStatus=document.querySelector('#move-observed-status');let observationTimer=null;
 function observeTransport(state){
  clearInterval(observationTimer);observationTimer=null;
  if(!state){observedStatus.textContent='Device playback and recording not reported.';return;}
  const receivedAt=performance.now(),phase={idle:'Not recording',armed:'Recording armed','count-in':'Count-in',recording:'Recording'}[state.phase];
  const target=state.track===null?'':` · Track ${state.track+1}${state.slot===null?'':` / Clip ${state.slot+1}`}`;
  const render=()=>{const age=Math.max(0,Math.floor((performance.now()-receivedAt)/1000));observedStatus.textContent=`Move last reported: ${state.playing?'Playing':'Stopped'} · ${phase}${target} · received ${age}s ago${age>=5?' · no recent report':''}`;};
  render();observationTimer=setInterval(render,1000);
 }
 const check=document.querySelector('#move-check'),capabilityStatus=document.querySelector('#move-capabilities');
 let capabilityRequest=null;
 const cancelCheck=()=>{if(capabilityRequest)diagnostics.metadata('not-checked');capabilityRequest?.abort();capabilityRequest=null;check.disabled=false;capabilityStatus.textContent='Capabilities not checked. Check reads installed module metadata only.';};
 const transportButtons=[...document.querySelectorAll('[data-move-transport]')];
 const controlState=(ready,message)=>{if(!ready)observeTransport(null);for(const button of transportButtons)button.disabled=!ready;transportStatus.textContent=message;};
 const isBrowser=()=>connection.engine==='browser'&&!connection.busy&&connection.ready;
 const scaleFinder=mountScaleFinderUI({send,isBrowser});
 connection=createMoveConnection({browser,diagnostics,inputs:{disable(){workspace?.suspend();inputs.disable();}},pageURL:location.href,onFrame:frame=>surface.update(frame),
  onState:({engine,state,message})=>{
   if(state==='switching')cancelCheck();
   const local=engine==='browser',switching=state==='switching'||!connection.ready;
   if(workspaceAvailable!==(local&&!switching)){workspaceAvailable=local&&!switching;workspace?.setAvailable(workspaceAvailable);}
   engineSelector.value=engine;engineSelector.disabled=state==='switching';
   document.querySelector('#engine-status').textContent=message;
   document.querySelector('#engine-status').dataset.state=state;
   document.querySelector('#move-connection').hidden=local;
   document.querySelector('#browser-build').hidden=!browser||!local||switching;
   document.querySelector('#engine-mode-label').textContent=local?'Browser studio':'Move device';
   if(!['connecting','connected'].includes(state))controlState(false,local?'':'Read-only · enable paired transport before connecting');
   transportEnabled.disabled=pairingKey.disabled=address.disabled=connect.disabled=switching||state==='connecting'||state==='connected';
   disconnect.disabled=local||switching||!['connecting','connected'].includes(state);
   for(const id of ['audio','audio-test','stop','monitor-level'])document.querySelector('#'+id).disabled=!local||switching;
   for(const selector of ['.accompaniment','.played-readout','#sessions','#audio-settings'])document.querySelector(selector).hidden=!local;
   document.querySelector('.screen-hint').textContent=local?'Drag a displayed parameter to adjust it; tap to touch its knob.':'Live device pixels. Rich labels and remote gestures are unavailable in this protocol.';
   document.querySelector('#coach').hidden=!local||switching||!lessons;
   if(!local){
    lessons?.end();
    scaleFinder.stop();surface.setSemanticAvailable(false);
    playMode.disabled=true;playMode.replaceChildren(new Option('Read on Move display',''));
    currentMode=null;modeNames='';lastTrack=-1;
    feedback.textContent=state==='connected'?'Use physical controls for pads, knobs and recording · audio plays on Move':message;
    audioStatus.textContent=!browser?(startupError?'Browser engine unavailable · audio plays on Move':'Browser studio not loaded · select Browser to open it'):connection.ready?'Browser engine suspended · browser session retained · no session transfer':'Waiting for browser suspension acknowledgment';
   }else if(!switching){audioStatus.textContent='Browser audio off · tap Enable audio to listen';}
  }});
 workspace=mountMoveWorkspace({connection,inputs,openComponent:surface.openComponent});
 engineSelector.onchange=async()=>{
  if(sessionUI?.isBusy()){engineSelector.value=connection.engine;return;}
  if(moveOnly&&engineSelector.value==='browser'){
   connection.disconnect('engine-change');
   const target=new URL(location.href);target.searchParams.delete('engine');location.assign(target.href);return;
  }
  errorBox.textContent='';await connection.select(engineSelector.value);
 };
 let addressEdited=false;
 address.addEventListener('input',()=>{addressEdited=true;cancelCheck();diagnostics.reset();if(startupError)diagnostics.event('browser-startup-failed');reportStatus.textContent='Connection evidence reset for the changed address.';});
 const discovery=new AbortController(),discoveryTimeout=setTimeout(()=>discovery.abort(),3000);
 discoverPageCompanion(location.href,{signal:discovery.signal}).then(endpoint=>{
  if(!endpoint||discovery.signal.aborted||addressEdited||address.value||connection.engine==='move'&&address.disabled)return;
  address.value=endpoint;
  document.querySelector('#move-endpoint-hint').textContent='This local companion address is ready. Choose Connect explicitly; Move has not been contacted.';
 }).finally(()=>clearTimeout(discoveryTimeout));
 check.onclick=async()=>{
  cancelCheck();const request=new AbortController();capabilityRequest=request;check.disabled=true;capabilityStatus.textContent='Checking installed module metadata…';diagnostics.metadata('checking');
  const timeout=setTimeout(()=>request.abort(),6000);
  try{const info=await readDeviceCapabilities(address.value,location.href,{signal:request.signal});if(capabilityRequest===request){capabilityStatus.textContent=formatDeviceCapabilities(info);diagnostics.metadata('available',info);}}
  catch(error){if(capabilityRequest===request){diagnostics.metadata(request.signal.aborted?'timeout':'unavailable');capabilityStatus.textContent=request.signal.aborted?'Capability check timed out. Check the companion and Move addresses.':error.message;}}
  finally{clearTimeout(timeout);if(capabilityRequest===request){capabilityRequest=null;check.disabled=false;}}
 };
 transportEnabled.onchange=()=>{pairingKey.hidden=!transportEnabled.checked;if(!transportEnabled.checked)pairingKey.value='';};
 connect.onclick=()=>{const key=transportEnabled.checked?pairingKey.value.trim():undefined;pairingKey.value='';if(transportEnabled.checked&&!/^[a-f0-9]{64}$/.test(key)){diagnostics.begin(address.value,true);diagnostics.event('pairing-key-invalid');controlState(false,'Enter the 64-character pairing key printed by the companion.');return;}connection.connect(address.value,{pairingKey:key,onControlState:controlState,onObservation:observeTransport});};
 for(const button of transportButtons)button.onclick=()=>{if(!connection.transport(button.dataset.moveTransport))transportStatus.textContent='Request not sent · transport unavailable or busy';};
 disconnect.onclick=()=>connection.disconnect();
 window.addEventListener('pagehide',()=>{discovery.abort();cancelCheck();connection.disconnect('page-exit');});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&connection.engine==='move')connection.disconnect('hidden');});
 const zoom=document.querySelector('#display-size'),sharp=document.querySelector('#display-sharp');
 zoom.onchange=()=>document.documentElement.style.setProperty('--display-width',zoom.value+'px');
 if(browser){
 playMode.onchange=()=>{
  if(currentMode===null)return;
  if(!inputs.isHeld())send({type:'move_mode',previous:currentMode,mode:Number(playMode.value)});
  // Reconcile from the engine, including a refused choice during motif editing.
  playMode.value=String(currentMode);playMode.disabled=true;
 };
 let accompaniment=null;
 compSource.onchange=()=>{
  if(!accompaniment)return;
  compSource.dataset.setting=''; // Reconcile the selection even if the engine refuses it.
  send({type:'move_comp_source',group:accompaniment.group,source:Number(compSource.value)});
 };
 let stopped=true,lastPress=null,lastOutput=null;
 const disableAudio=()=>audio.disable();
 audio.onStatus=text=>{audioStatus.textContent=text;};
 audio.onDisable=()=>{audioButton.textContent='Enable audio';audioButton.setAttribute('aria-pressed','false');};
 audio.onDiagnostic=value=>{document.querySelector('#audio-report').textContent=JSON.stringify(value,null,2);};
 audioButton.onclick=async()=>{
  if(!isBrowser())return;
  if(audio.enabled){disableAudio();return;}
  audioButton.disabled=true;
  try{if(await audio.enable()){audioButton.textContent='Disable audio';audioButton.setAttribute('aria-pressed','true');}}
  catch(error){audioStatus.textContent=error.message;}finally{audioButton.disabled=!isBrowser();}
 };
 document.querySelector('#audio-test').onclick=async()=>{if(!isBrowser())return;try{await audio.testSpeaker();if(audio.enabled){audioButton.textContent='Disable audio';audioButton.setAttribute('aria-pressed','true');}}catch(error){audioStatus.textContent=error.message;}};
 monitor.oninput=event=>{audio.master=Number(event.target.value);volume(audio.master);if(audio.gain)audio.gain.gain.value=audio.master;};
 volume(audio.master);
 const justPlay=document.querySelector('#just-play'),tip=document.querySelector('#start-tip');
 let latest={},starting=false;
 async function play(){
  if(starting||!isBrowser()||inputs.isHeld()||!sessionUI)return;
  starting=true;
  try{
   if(!audio.enabled)await audioButton.onclick();
   if(!audio.enabled||!isBrowser()||inputs.isHeld())return;
   if(stopped)send({type:'dev_transport',action:'play'});
  }finally{starting=false;}
 }
 justPlay.onclick=play;
 document.querySelector('#coach').hidden=false;
 tip.textContent='Opening your session…';
 lessons=mountStudioKit({play,held:inputs.isHeld,showSurface(){
  for(const box of document.querySelectorAll('[data-show-component="controls"],[data-show-component="pads"]'))if(!box.checked)box.click();
 },context:()=>({
  mode:latest.mode,track:String(latest.track),lastControl,style:document.body.dataset.surface,
  versions:document.querySelector('#build-running').textContent,
  playing:stopped?'Stopped':'Playing',audio:audio.enabled?'On':'Off',starter:starter?'I–V–vi–IV':'No'
 })});
 document.querySelector('#stop').onclick=()=>{lessons.event('Stop & release');inputs.release();errorBox.textContent='';};
 socket.onmessage=({data})=>{
  if(!connection.acceptBrowserFrame())return;
  const message=JSON.parse(data);
  if(message.type==='error'||message.type==='audio_error'){errorBox.textContent=message.message;return;}
  workspace.receive(message);
  if(!message.move)return;
  const frame=message.move;
  const names=JSON.stringify(frame.modes);
  if(names!==modeNames){
   modeNames=names;playMode.replaceChildren(...frame.modes.map((name,index)=>{
    const option=document.createElement('option');option.value=index;option.textContent=name;return option;
   }));
  }
  currentMode=frame.mode;playMode.value=String(currentMode);
  scaleFinder.update(frame);
  playMode.disabled=!frame.ready||frame.held>0||inputs.isHeld();
  accompaniment=frame.accompaniment;
  if(accompaniment){
   const {melody,comp,source}=accompaniment;
   if(compSource.dataset.setting!==`${accompaniment.group}:${source}`){compSource.value=String(source);compSource.dataset.setting=`${accompaniment.group}:${source}`;}
   compSource.disabled=!frame.ready||frame.held>0||accompaniment.overridden;
   document.querySelector('#comp-route').textContent=`Track ${melody+1} melody · Track ${comp+1} comp`;
   document.querySelector('#comp-explanation').textContent=[
    `Playing Track ${melody+1} also triggers Track ${comp+1}. Approach pads can sound together with their target. Choose Clip for independent playing.`,
    `Track ${comp+1} plays its own clip. Track ${melody+1} pads play without linked comp accompaniment.`,
    `Track ${comp+1} uses independent pads in Joint Play. It does not follow Track ${melody+1}.`,
    `Track ${comp+1} keeps its clip rhythm; Track ${melody+1} guides its register.`
   ][source];
   if(accompaniment.overridden){
    document.querySelector('#comp-route').textContent='Chord Play accompaniment';
    document.querySelector('#comp-explanation').textContent='Use the on-screen Chord Play controls for its accompaniment. The bank’s Comp source resumes when you leave Chord Play.';
   }
  }
  const status=Object.fromEntries((message.params?.status??'').split(' ').map(field=>field.split('=')));
  surface.update(frame,Number(status.bpm)/100);
  if(lastPress!==frame.lastPlayed?.serial){
   lastPress=frame.lastPlayed?.serial;
   document.querySelector('#played-intent').textContent=frame.lastPlayed?`Pad ${frame.lastPlayed.pad+1} · ${frame.lastPlayed.label.description}`:'Tap a pad to inspect its musical input.';
  }
  if(lastOutput!==frame.lastOutput?.serial){
   lastOutput=frame.lastOutput?.serial;
   document.querySelector('#played-output').textContent=frame.lastOutput?
    frame.lastOutput.outputs.map(output=>`Ch ${output.channel}: ${output.names.join(' · ')}`).join(' / '):
    'Rendered notes appear here, grouped by MIDI channel.';
  }
  stopped=status.play==='0';
  const info=(message.params?.['motif_clip_info_'+frame.track]??'').split(','),notes=Number(info[4]??0);
  const mode=frame.modes[frame.mode];
  feedback.textContent=`Track ${frame.track+1} · ${mode} · ${status.cin==='1'?'Count-in':status.rec==='1'?'Recording':stopped?'Stopped':'Playing'} · ${notes} ${notes===1?'note':'notes'}`;
  if(lastTrack!==frame.track){lastTrack=frame.track;connection.watch('surface',['motif_clip_info_'+frame.track]);}
  latest={mode,track:frame.track+1,playing:!stopped,audio:audio.enabled,starter,notes,style:document.body.dataset.surface,compSource:frame.accompaniment?.source};
  lessons.update(latest);
  const playing=!stopped&&audio.enabled;
  const messageTip=!sessionUI?'Opening your session…':starter?(playing?'Try Track 4 · play the bottom row':'C · G · Am · F on Track 1'):(playing?'Tap pads to play along':notes?'Play your session or try a lesson':'Try the four-chord loop or tap a pad');
  if(tip.textContent!==messageTip)tip.textContent=messageTip;
  justPlay.disabled=playing||!frame.ready||!sessionUI;
  if(justPlay.textContent!==(playing?'Playing':'Just play'))justPlay.textContent=playing?'Playing':'Just play';
  if(frame.ready)inputs.enable();
 };
 socket.onerror=error=>{errorBox.textContent=error.message??'Engine connection failed';};
 socket.onclose=()=>{scaleFinder.stop();connection.browserClosed();disableAudio();feedback.textContent='Engine closed · reload to restart';compSource.disabled=playMode.disabled=true;};
 send({type:'subscribe_tool'});
 for(const id of ['audio','audio-test','stop'])document.querySelector('#'+id).disabled=false;
 mountBrowserBuild(audio.build,metadata);
 audio.onDiagnostic(audio.diagnostic());
 document.addEventListener('visibilitychange',()=>{if(document.hidden)disableAudio();});
 sessionUI=await mountSessions({sessions,storageKey:'move',initialStarter:!params.has('view')&&params.get('start')!=='blank',legacyStorageKeys:['current'],isActive:isBrowser,captureUI:()=>({starter:starter?'I-V-vi-IV':null,monitor:audio.master,displayWidth:Number(zoom.value),displaySharp:sharp.checked,workspace:workspace.capture()}),
  restoreUI:ui=>{starter=ui?.starter==='I-V-vi-IV';workspace.restore(ui?.workspace);audio.master=Number.isFinite(ui?.monitor)?Math.max(0,Math.min(1,ui.monitor)):.35;volume(audio.master);zoom.value=String([384,512,640].includes(ui?.displayWidth)?ui.displayWidth:512);zoom.onchange();sharp.checked=ui?.displaySharp!==false;sharp.dispatchEvent(new Event('change'));},
  disableAudio,isStopped:()=>isBrowser()&&stopped&&!inputs.isHeld(),release:()=>{inputs.release();}});
 document.querySelector('#coach').hidden=!isBrowser();
 }else{
  connection.disconnect();
  setStyle('studio');
  if(startupError)errorBox.textContent='Browser engine could not start: '+startupError.message+'. Move connections remain available. Reload to retry the browser engine.';
  document.querySelector('#build').textContent=(startupError?'Browser engine unavailable':'Browser studio not loaded')+' · saved browser sessions have not been opened';
  engineSelector.querySelector('[value="browser"]').disabled=!!startupError;
 }
 engineSelector.disabled=false;
}catch(error){errorBox.textContent='Cannot start Move: '+error.message;feedback.textContent='Engine unavailable';}

// A release check is advisory. Never swap a running worker or reload a session.
function mountBrowserBuild(build,metadata){
 const panel=document.querySelector('#browser-build'),summary=document.querySelector('#build-versions');
 const status=document.querySelector('#build-status'),check=document.querySelector('#check-build'),notice=document.querySelector('#build-update');
 const movy=info=>info?.engineSource?.releaseVersion??info?.engineSource?.integrationVersion;
 const versions=info=>`HarmonyBus ${info?.harmonyBus?.version??'unknown'} · Movy ${movy(info)??'unknown'} · Schwung ${info?.schwungVersion??'unknown'}`;
 const valid=info=>info?.schema===1&&/^[0-9a-f]{64}$/.test(info.wasmSha256)
  &&[info.harmonyBus?.version,movy(info),info.schwungVersion].every(version=>typeof version==='string'&&/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(version));
 const loaded={...build,harmonyBus:{...build?.harmonyBus,version:metadata.version??build?.harmonyBus?.version}};
 const running=versions(loaded);
 summary.textContent=running.replace(/^HarmonyBus /,'HB ').replace(/Movy \d+\.\d+\.\d+-hbclean\.(\d+)/,'Movy $1');
 document.querySelector('#build-running').textContent=running;
 document.querySelector('#build').textContent=`${running} · engine ${build?.engineSource?.commit?.slice(0,12)??'unknown'} · UI ${build?.hostSource?.commit?.slice(0,12)??'local'} · 44,100 Hz`;
 panel.hidden=false;
 async function refresh(){
  if(panel.hidden||document.hidden||check.disabled)return;
  check.disabled=true;
  status.textContent='Checking this site…';
  const request=new AbortController(),timeout=setTimeout(()=>request.abort(),8000);
  try{
   const response=await fetch('/wasm/build/full/build-info.json',{cache:'no-store',signal:request.signal});
   const latest=response.ok?await response.json():null;
   if(!valid(latest)||!valid(loaded)||metadata.version!==build.harmonyBus?.version)throw new Error('Incomplete build details');
   const changed=latest.wasmSha256!==loaded.wasmSha256||latest.hostSource?.commit!==loaded.hostSource?.commit||versions(latest)!==running;
   panel.dataset.state=changed?'update':'current';
   notice.hidden=!changed;
   status.textContent=changed
    ?`Available on this site · ${versions(latest)}. Save your session, then reload to update.`
    :`Matches this site · checked ${new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}`;
  }catch{
   panel.dataset.state='unavailable';
   notice.hidden=true;
   status.textContent='Could not verify the latest site build. You can keep playing and check again later.';
  }finally{clearTimeout(timeout);check.disabled=false;}
 }
 check.onclick=refresh;
 document.addEventListener('visibilitychange',refresh);
 const timer=setInterval(refresh,15*60*1000);
 window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
 refresh();
}
