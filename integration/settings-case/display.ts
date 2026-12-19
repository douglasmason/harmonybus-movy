import {primaryFont,selectPrimaryFont} from '../font/primary.mjs';
import {appState} from './state.js';
import {seqState} from '../seq/state.js';

export const fontParameter={key:'ui_primary_font',name:'Primary Font',short_name:'Font',type:'enum',options:['Mixed','Block'],options_as_string:true,default:'Mixed'};
const path='/data/UserData/schwung/movy-primary-font.txt';
let pending=false,after=0;

export function initFont():void {
    try {if(typeof host_read_file==='function')selectPrimaryFont(host_read_file(path)?.trim()??'Mixed');} catch { /* First launch. */ }
}
export function fontValue():string {return primaryFont();}
export function changeFont(value:string):void {
    const previous=primaryFont();
    selectPrimaryFont(value);
    if(previous===primaryFont())return;
    appState.dirty=true;
    pending=true;after=Date.now()+1000;
}
export function saveFontWhenIdle():void {
    if(!pending||seqState.playing||seqState.recording||Date.now()<after)return;
    after=Date.now()+30000;
    try {
        if(typeof host_write_file==='function'&&typeof host_read_file==='function'){
            host_write_file(path,primaryFont());
            pending=host_read_file(path)!==primaryFont();
        }
    } catch { /* Keep the live choice and retry when stopped. */ }
}
