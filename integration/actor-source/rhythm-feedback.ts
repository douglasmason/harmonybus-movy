import {sourceSnapshot} from './source-overview.js';
import {actorTrack} from './session-roles.js';
import {fontPrint} from '../font/index.js';
import {appState, VIEW_BROWSE, VIEW_FILE_BROWSE} from '../app/state.js';
import {settingsActive} from './hb-settings.js';
import {paramPageActive} from './param-page.js';
import type {SchwungPage} from '../renderer/schwung-page.js';

export interface RhythmFeedbackView {
    step:number; hits:number; notes:number; softened:number;
    track:number; slot:number; lane:number; duck:boolean;
}
let previousFeedbackState:unknown;
let previousFeedback:RhythmFeedbackView|null=null;

/** Shares the same cached native read as the eight Source Preview knobs. */
export function rhythmFeedbackView(actor:number):RhythmFeedbackView|null {
    const state=sourceSnapshot(actor);
    if(state===previousFeedbackState && state?.actor===actor)return previousFeedback;
    previousFeedbackState=state;
    const value=state?.rhythm_feedback,source=state?.sources?.[1];
    if(state?.schema!==1||state.actor!==actor||!value||!source)return previousFeedback=null;
    if(!Number.isInteger(value.step)||value.step< -1||value.step>15||
        ![value.hits,value.notes,value.softened].every(mask=>Number.isInteger(mask)&&mask>=0&&mask<=65535))return previousFeedback=null;
    if(previousFeedback && previousFeedback.step===value.step && previousFeedback.hits===value.hits &&
        previousFeedback.notes===value.notes && previousFeedback.softened===value.softened &&
        previousFeedback.track===source.track && previousFeedback.slot===source.slot &&
        previousFeedback.lane===(state.rhythm_pitch??-1) && previousFeedback.duck===(state.duck_depth>0))return previousFeedback;
    return previousFeedback={step:value.step,hits:value.hits,notes:value.notes,softened:value.softened,
        track:source.track,slot:source.slot,lane:state.rhythm_pitch??-1,duck:state.duck_depth>0};
}

export function drawRhythmFeedback(base:number,page:SchwungPage):void {
    const view=visibleRhythmFeedback(base,page);
    if(!view)return;
    fill_rect(0,12,128,44,0);
    fontPrint(1,12,'T'+(view.track+1)+' C'+(view.slot+1)+(view.lane>=0?'  n'+view.lane:'  All notes'),1);
    fontPrint(1,24,'Source',1);
    fontPrint(1,36,'Actor',1);
    for(let step=0;step<16;step++){
        const x=32+step*5+Math.floor(step/4)*4,bit=1<<step;
        if(view.hits&bit)fill_rect(x,25,4,6,1);else fill_rect(x+1,28,2,1,1);
        if(view.notes&bit){
            fill_rect(x,37,4,6,1);
            if(view.softened&bit)fill_rect(x+1,38,2,4,0);
        }else fill_rect(x+1,40,2,1,1);
        if(step===view.step)fill_rect(x,45,4,2,1);
    }
    if(view.duck)fontPrint(1,48,'Hollow = softer',1);
}

/** Only an unobscured actor Source Preview owns the rhythm display. */
function visibleRhythmFeedback(base:number,page:SchwungPage) {
    const match=/^joint_preview_([0-3])_state$/.exec(page.keyAt(0)??'');
    if(!match || settingsActive() || paramPageActive() || [VIEW_BROWSE,VIEW_FILE_BROWSE].includes(appState.currentView))return null;
    const state=page.ctl.state;
    if(page.ctl.hbNavigation?.isMenu() || state.peek || state.pickerOpen || state.hintLines ||
        state.menuEntered || state.touched>=0)return null;
    return rhythmFeedbackView(actorTrack(base,Number(match[1])));
}
let lastRhythmFeedback:ReturnType<typeof rhythmFeedbackView>=null;
export function tickRhythmFeedback(base:number,page:SchwungPage):void {
    const next=visibleRhythmFeedback(base,page);
    if(next!==lastRhythmFeedback){lastRhythmFeedback=next;appState.dirty=true;}
}
