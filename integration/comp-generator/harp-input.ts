/** Remote fingers own ordinary track input through the existing surface ledger.
 * A crossed string rings until that finger lifts. Eight fingers × sixteen
 * strings exactly cover the Remote UI source's 128 available addresses. */
import {surfaceInput} from '../surfaces/input.js';
import {portFor} from '../track/registry.js';
import {recordParamOp} from '../undo/record.js';
import {undoableEdit} from '../undo/edit.js';

type Finger = {track:number; slot:number; last:number; strings:number; expires:number};
const fingers = new Map<string,Finger>();
let watchUntil=0, watchedTrack=-1, readAt=-Infinity, view='';
const manualSettings: [string,string][] = [
    ['midi_fx1:chord_mode','Off'],['midi_fx1:arp_playback','Together'],
    ['midi_fx1:rhythm_gen_pattern','Off'],['midi_fx1:content_map','Chord Strings'],
];
function send(finger:Finger,string:number,status:number,value:number):boolean {
    return surfaceInput.enqueue(2,{track:finger.track,status,note:finger.slot*16+string,
        pitch:60+string,value,shift:0,row:-1,full:0});
}
function finish(id:string,finger:Finger):void {
    for(let string=0;string<16;string++)if(finger.strings&(1<<string))send(finger,string,128,0);
    fingers.delete(id);
}
export function releaseHarp():void {
    if(fingers.size){surfaceInput.release(2);fingers.clear();}
    watchedTrack=-1;view='';watchUntil=0;
}
export function tickHarp(track:number,now:number):void {
    if(!fingers.size)return;
    for(const [id,finger] of fingers)if(finger.track!==track||now>=finger.expires)finish(id,finger);
}
export function harpView(track:number,now:number):string {
    if(track!==watchedTrack||now>=watchUntil)return '';
    if(now>=readAt&&now-readAt<120)return view;
    readAt=now;
    view=portFor(track).getParam('midi_fx1:chord_strings_view')??'';
    if(!view.startsWith('hs1,'))for(const [id,finger] of fingers)finish(id,finger);
    return view;
}
export function harpAction(fields:string[],track:number,now:number):void {
    const [target,action,id,position,force]=fields;
    if(target!==String(track))return;
    if(action==='watch'&&fields.length===2){
        if(watchedTrack!==track){view='';readAt=-Infinity;}
        watchedTrack=track;watchUntil=now+1200;return;
    }
    if(watchedTrack!==track||now>=watchUntil)return;
    if(action==='choose'&&fields.length===2&&(view==='choose'||view==='layered')){
        const port=portFor(track);
        const before=port.getMany(manualSettings.map(([key])=>key));
        if(before.length!==manualSettings.length||before.some(value=>!value||value==='--'))return;
        undoableEdit('Set','Manual chord strings',()=>{
            manualSettings.forEach(([key,value],index)=>{
                if(before[index]!==value&&port.setParam(key,value))recordParamOp(track,key,before[index],value);
            });
        });
        readAt=-Infinity;return;
    }
    if(!id||!/^\w{1,32}$/.test(id))return;
    let finger=fingers.get(id);
    if(action==='off'&&fields.length===3){if(finger)finish(id,finger);return;}
    if(action==='hold'&&fields.length===3){if(finger)finger.expires=now+900;return;}
    if(!view.startsWith('hs1,')||fields.length!==5||!/^\d+$/.test(position)||!/^\d+$/.test(force))return;
    const string=Number(position),velocity=Number(force);
    if(string>15||velocity<1||velocity>127)return;
    if(action==='down'){
        if(finger||fingers.size>=8)return;
        let used=0;for(const other of fingers.values())used|=1<<other.slot;
        let slot=0;while(used&(1<<slot))slot++;
        finger={track,slot,last:string,strings:0,expires:now+900};fingers.set(id,finger);
    }else if(action!=='move'||!finger)return;
    finger.expires=now+900;
    if(action==='move'&&finger.last===string){send(finger,string,160,velocity);return;}
    const step=string>=finger.last?1:-1;
    for(let crossed=action==='down'?string:finger.last+step;;crossed+=step){
        if(!send(finger,crossed,144,velocity)){
            // Queue overflow fences this source. No old contact may resume it.
            fingers.clear();return;
        }
        finger.strings|=1<<crossed;
        if(crossed===string)break;
    }
    finger.last=string;
}
