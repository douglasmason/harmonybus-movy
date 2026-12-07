/** Clips and actor libraries share prepared previews and one atomic Fill write. */
import {appState} from '../app/state.js';
import {seqState} from './state.js';
import {engineReady,engineGeneration,seqCmd,seqCmdFlush,requestLabelSync} from './engine.js';
import {currentSetUuid} from './set-session.js';
import {portFor} from '../track/registry.js';
import {undoableEdit} from '../undo/edit.js';
import {seqToast} from './render.js';
import {fontPrint} from '../font/index.js';
import {fitHeaderText} from '../renderer/header.js';
import {clipsPage,setClipsPage} from './clips-layout.js';
import {drumFillTrack} from './clip-page.js';
import fields from './part-settings.json';
import {partNamesFor,partStockCount} from './part-library.js';
import {userParts,type UserPart,type PartKind} from './part-storage.js';
let active=false,choices=[1,0,2,0,1,0],keep=false;
let pitchRotation=0,rhythmRotation=0;
let phraseAccent=0;
let savedRhythm:[number,number]=[2,0];
const grainRates=['1/16','1/8','1/4','1/2','1 bar'];
const grainHeads=['Forward','+ Reverse','+ PingPong','+ Forward'];
let preview='',request='',generation=0,set:string|null=null,peekUntil=0,message='',refreshAt=0;
let lanePage=0;
let libraryEntry:UserPart|null=null;
let stagedLibrary:{bank:number;choice:number;payload:string;generation:number}|null=null;
type FillSnapshot={
    choices:number[]; keep:boolean; pitchRotation:number; rhythmRotation:number; phraseAccent:number; savedRhythm:[number,number];
    request:string; preview:string; generation:number; set:string|null;
    libraryEntry:UserPart|null;
};
// The two memories belong to the current Fill session only. Neither stores a
// rendered clip nor creates a second note scheduler or Undo history.
let memories:[FillSnapshot|null,FillSnapshot|null]=[null,null];
const libraryKind=(selection=choices):PartKind|null=>selection[0]===16?'comp':selection[0]===17?'bass':null;
const sourceIsDrum=():boolean=>!libraryKind()&&drumFillTrack(choices[0]);
const blendsAccents=():boolean=>choices[5]<2&&!sourceIsDrum();
const selectedEntry=(selection=choices):UserPart|null=>{
    const kind=libraryKind(selection);return kind&&selection[1]>=partStockCount(kind)?userParts(kind)[selection[1]-partStockCount(kind)]??null:null;
};
const sameEntry=(first:UserPart|null,second:UserPart|null):boolean=>first?.payload===second?.payload&&first?.synth===second?.synth;
function prepareLibrary(selection:number[],entry:UserPart|null):void {
    if(!entry)return;
    if(stagedLibrary?.bank===selection[0]&&stagedLibrary.choice===selection[1]&&
        stagedLibrary.payload===entry.payload&&stagedLibrary.generation===engineGeneration())return;
    seqCmd(`filllibrary ${selection[0]} ${selection[1]} ${entry.payload}`);seqCmdFlush();
    stagedLibrary={bank:selection[0],choice:selection[1],payload:entry.payload,generation:engineGeneration()};
}
const validPreview=():boolean=>!refreshAt&&/^[0-9a-f]+\|/.test(preview)&&
    generation===engineGeneration()&&set===currentSetUuid();
function fillMemory(slot:number,save:boolean):void{
    const name=slot===0?'A':'B';
    if(save){
        if(!validPreview()||!engineReady()){seqToast('Finish preview before saving '+name);return;}
        memories[slot]={
            choices:[...choices],keep,pitchRotation,rhythmRotation,phraseAccent,savedRhythm:[...savedRhythm],
            request,preview,generation,set,libraryEntry:libraryEntry?{...libraryEntry}:null,
        };
        message='Saved '+name;seqToast('Fill '+name+' saved');
    }else{
        const saved=memories[slot];
        if(!saved){seqToast('Fill '+name+' empty');return;}
        if(!engineReady()||saved.set!==currentSetUuid()||saved.generation!==engineGeneration()){
            seqToast('Fill '+name+' belongs to another set');return;
        }
        // Recompute once on an explicit recall. A stale donor must never be
        // silently substituted for the exact material the user bookmarked.
        if(!sameEntry(saved.libraryEntry,selectedEntry(saved.choices))){seqToast('Fill '+name+' saved style changed');return;}
        prepareLibrary(saved.choices,saved.libraryEntry);
        const current=get('fill_preview_'+saved.request);
        if(current!==saved.preview){seqToast('Fill '+name+' source changed');return;}
        choices=[...saved.choices];keep=saved.keep;
        libraryEntry=saved.libraryEntry?{...saved.libraryEntry}:null;
        pitchRotation=saved.pitchRotation;rhythmRotation=saved.rhythmRotation;
        phraseAccent=saved.phraseAccent;
        savedRhythm=[...saved.savedRhythm];
        request=saved.request;preview=current;
        generation=engineGeneration();set=currentSetUuid();refreshAt=0;
        lanePage=0;peekUntil=Date.now()+1800;
        message='Recalled '+name;seqToast('Fill '+name+' recalled');
    }
    appState.dirty=true;
}
const previewLanes=():number[]=>preview.startsWith('error:')?[]:(preview.split('|')[5]??'').split(',').filter(Boolean).map(Number);
export function fillActive():boolean{return active&&seqState.sessionMode&&clipsPage===0;}
const get=(key:string):string=>String(host_module_get_param(key)??'');
export function setFillActive(enabled:boolean):void {
    active=enabled;message='';refreshAt=0;
    if(enabled){pitchRotation=0;rhythmRotation=0;phraseAccent=0;memories=[null,null];setClipsPage(0);refresh();}
    appState.dirty=true;
}
function refresh():void {
    refreshAt=0;
    const original=sourceIsDrum()||choices[5]===2;
    const values=[...choices.slice(0,5),original?2:choices[5]];
    // Recent sits one detent before Clip 1. The eight clip slots keep their wire values.
    if(values[1]===-1)values[1]=8;
    if(values[3]===-1)values[3]=8;
    if(choices[5]===4){values[2]=0;values[3]=0;}
    // Keep default six-field requests byte-for-byte compatible.
    const accent=blendsAccents()?phraseAccent:0;
    if(!original&&(pitchRotation||rhythmRotation||accent))values.push(pitchRotation,rhythmRotation);
    if(accent)values.push(accent);
    request=values.join('_');
    generation=engineGeneration();set=currentSetUuid();
    const kind=libraryKind();libraryEntry=selectedEntry();
    if(!engineReady())preview='error:Engine unavailable';
    else if(kind&&choices[1]>=partStockCount(kind)&&!libraryEntry)preview='error:Empty user style';
    else {prepareLibrary(choices,libraryEntry);preview=get('fill_preview_'+request);}
    lanePage=Math.min(lanePage,Math.max(0,Math.ceil(previewLanes().length/4)-1));
    peekUntil=Date.now()+1800;message='';appState.dirty=true;
}
function queuePreview():void {
    refreshAt=Date.now()+70;preview='error:Preparing preview';message='';appState.dirty=true;
}
export function fillTick():void{
    if(active&&(!seqState.sessionMode||set!==currentSetUuid()||generation!==engineGeneration())){active=false;appState.dirty=true;}
    if(fillActive()&&refreshAt&&Date.now()>=refreshAt)refresh();
    if(peekUntil&&Date.now()>=peekUntil){peekUntil=0;appState.dirty=true;}
}
export function fillMidi(data:number[]):boolean {
    if(!fillActive())return false;
    const status=data[0]&240,key=data[1],value=data[2];
    if((status===144||status===128)&&key<8){if(status===144&&value){if(key===7)setFillActive(false);else refresh();}return true;}
    if(status!==176)return false;
    if(key===14&&blendsAccents()){
        if(!value)return true;
        const next=Math.max(0,Math.min(100,phraseAccent+25*(value<64?value:value-128)));
        if(next!==phraseAccent){phraseAccent=next;queuePreview();}
        return true;
    }
    if(key===51||key===14||key===MoveMainButton){if(value)setFillActive(false);return true;}
    if(key<71||key>78)return false;
    if(!value)return true;const knob=key-71,direction=value<64?1:-1;
    if(appState.shiftHeld&&knob>=4){
        if(knob===4)fillMemory(0,true);     // Shift+5: store A.
        else if(knob===5)fillMemory(1,true);// Shift+6: store B.
        else if(knob===6)fillMemory(0,false);// Shift+7: recall A.
        else fillMemory(1,false);          // Shift+8: recall B.
        return true;
    }
    if(sourceIsDrum()&&(knob===2||knob===3))return true;
    if(choices[5]===4&&(knob===2||knob===3)){seqToast('Recorded XY uses the saved Source Weaving route');return true;}
    if(libraryKind()&&choices[5]===2&&(knob===2||knob===3)){seqToast('Choose Sequence or Fit with K6');return true;}
    if(sourceIsDrum()&&knob===5){lanePage=Math.max(0,Math.min(Math.ceil(previewLanes().length/4)-1,lanePage+direction));peekUntil=Date.now()+1800;appState.dirty=true;return true;}
    if(knob<2)lanePage=0;
    if(appState.shiftHeld&&(knob===0||knob===2)){
        if(sourceIsDrum()||choices[5]===2||choices[5]===4){seqToast('Captured head motion cannot be rotated independently');return true;}
        if(knob===0)pitchRotation=(pitchRotation+direction+16)%16;
        else rhythmRotation=(rhythmRotation+direction+16)%16;
        queuePreview();
        return true;
    }
    if(knob<6){
        const oldKind=libraryKind(),oldAlignment=choices[5],grain=choices[5]===3;
        if(knob===5&&grain&&direction>0&&choices[1]<0){seqToast('Choose a saved clip for XY Bake');return true;}
        const bounds=[17,oldKind?partNamesFor(oldKind).length-1:7,grain?4:15,grain?3:7,16,oldKind?2:4];
        const recentPitch=knob===1&&!oldKind&&!sourceIsDrum()&&oldAlignment!==4;
        const recentRhythm=knob===3&&oldAlignment<2;
        const minimum=knob===4&&!(oldKind&&oldAlignment===2)?1:(recentPitch||recentRhythm)?-1:0;
        choices[knob]=Math.max(minimum,Math.min(bounds[knob],choices[knob]+direction));
        if(knob===0&&sourceIsDrum()&&choices[1]<0)choices[1]=0;
        const kind=libraryKind();
        if(knob===0&&kind!==oldKind){
            choices[1]=0;
            if(kind&&!(oldKind&&oldAlignment<2)){
                if(oldAlignment>=3)[choices[2],choices[3]]=[...savedRhythm];
                choices[4]=0;choices[5]=2;pitchRotation=0;rhythmRotation=0;
            }else choices[4]=Math.max(1,choices[4]);
        }
        if(knob===1&&kind&&choices[5]===2)choices[4]=0;
        if(knob===5&&choices[5]!==oldAlignment){
            if(kind)choices[4]=choices[5]===2?0:Math.max(1,choices[4]);
            if(choices[5]===3){
                if(oldAlignment!==4)savedRhythm=[choices[2],choices[3]];
                // Sparse Event Heads default to 1/8 with forward+reverse.
                choices[2]=1;choices[3]=1;
            }else if(choices[5]===4){
                if(oldAlignment!==3)savedRhythm=[choices[2],choices[3]];
                choices[2]=0;choices[3]=0;
            }else if(oldAlignment===3||oldAlignment===4){
                [choices[2],choices[3]]=[...savedRhythm];
            }
            pitchRotation=0;rhythmRotation=0;
        }
        queuePreview();
    }
    else if(knob===6){keep=direction>0;appState.dirty=true;}
    else setFillActive(false);
    return true;
}
export function fillCell(track:number,slot:number):boolean {
    if(!fillActive())return false;
    if(seqState.recording||seqState.countingIn){seqToast('Finish recording first');return true;}
    if(!engineReady()||generation!==engineGeneration()||set!==currentSetUuid()){setFillActive(false);return true;}
    if(!/^[0-9a-f]+\|/.test(preview)){seqToast(preview.replace(/^error:/,''));return true;}
    if(!sameEntry(libraryEntry,selectedEntry())){seqToast('Saved style changed - preview again');return true;}
    const drum=preview.split('|')[4]==='drums';
    if(drum!==drumFillTrack(track)){seqToast(drum?'Choose a drum destination':'Choose a melodic destination');return true;}
    let settingsWire='drums';
    if(!drum){
        const port=portFor(track);
        if(port.getParam('midi_fx1_module')!=='harmonybus'){seqToast('Destination needs HarmonyBus');return true;}
        if(libraryEntry&&libraryEntry.synth!==(port.getParam('synth_module')??'')){seqToast('Style needs its saved instrument');return true;}
        const values=port.getMany(fields.map(field=>'midi_fx1:'+field.key),true);
        const settings=fields.map((field,index)=>{const options=field.options as string[]|undefined;return options?options.indexOf(values[index]??''):Number(values[index]??NaN);});
        if(!settings.every((value,index)=>Number.isInteger(value)&&value>=fields[index].min&&value<=fields[index].max)){seqToast('Destination settings unavailable');return true;}
        settingsWire=settings.join(',');
    }
    const signature=get(`fill_target_${track}_${slot}`);if(!/^[0-9a-f]+$/.test(signature)){seqToast('Destination unavailable');return true;}
    // A failed A/B recall may have staged its donor; restore this exact draft.
    prepareLibrary(choices,libraryEntry);
    undoableEdit('FILL CLIP',`T${track+1} Clip ${slot+1}`,()=>{
        seqCmd(`clipfill ${track} ${slot} ${signature} ${request} ${preview.split('|')[0]} ${settingsWire} ${keep?'keep':'own'}`);seqCmdFlush();
        const result=get('part_result');
        if(result.startsWith('Filled')){message=`Filled T${track+1} Clip ${slot+1}`;seqState.session[track].exist|=1<<slot;requestLabelSync();}
        else message=result.replace(/^error:/,'');
        peekUntil=0;seqToast(message);
    });
    seqCmdFlush();appState.dirty=true;return true;
}
export function renderFill():boolean {
    if(!fillActive())return false;
    clear_screen();const line=(y:number,text:string)=>fontPrint(1,y,fitHeaderText(text,126),1);
    const drum=sourceIsDrum(),kind=libraryKind(),grain=!drum&&!kind&&choices[5]===3,
        recordedXY=!drum&&!kind&&choices[5]===4;
    if(drum&&peekUntil&&preview&&!preview.startsWith('error:')){
        const [,duration,count,encoded]=preview.split('|'),lanes=previewLanes();
        const notes=(encoded??'').split(';').filter(Boolean).map(note=>note.split(',').map(Number));
        const visibleLanes=lanes.slice(lanePage*4,lanePage*4+4);
        line(1,`DRUM T${choices[0]+1} C${choices[1]+1} / ${choices[4]} bars`);
        for(const [row,pitch] of visibleLanes.entries()){
            const top=12+row*10;fontPrint(1,top,String(pitch),1);
            for(const [tick,gate,note,velocity] of notes){if(note!==pitch)continue;
                const left=21+Math.floor(tick*105/Number(duration));
                fill_rect(left,top+2,Math.max(1,Math.min(127-left,Math.floor(gate*105/Number(duration)))),velocity>=96?4:2,1);
            }
        }
        line(55,`${notes.filter(note=>visibleLanes.includes(note[2])).length}/${count} hits 6:${lanePage+1}/${Math.max(1,Math.ceil(lanes.length/4))}`);
        return true;
    }
    const memoryLabel=(slot:number):string=>{
        const saved=memories[slot];
        if(!saved)return '-';
        return saved.keep===keep&&saved.pitchRotation===pitchRotation&&saved.phraseAccent===phraseAccent&&
            saved.rhythmRotation===rhythmRotation&&
            saved.choices.every((value,index)=>choices[index]===value)?'*':'+';
    };
    const memoryLabels=` A${memoryLabel(0)} B${memoryLabel(1)}`;
    const accentLabel=phraseAccent===0?'Rhythm':phraseAccent===100?'Phrase':`${phraseAccent}% phrase`;
    line(1,kind?`FILL ${kind==='comp'?'COMP':'BASS'} LIB`+memoryLabels:drum?'FILL DRUM'+memoryLabels:grain?`GRAIN H1:${pitchRotation} H2:${rhythmRotation}`+memoryLabels:recordedXY?`BAKE HEAD XY`+memoryLabels:`FILL P${pitchRotation} R${rhythmRotation}`+memoryLabels);
    line(12,kind?'1 Actor / 2 '+partNamesFor(kind)[choices[1]]:`1/2 ${recordedXY?'Take':'Pitch'} T${choices[0]+1} ${choices[1]<0?'Recent':'C'+(choices[1]+1)}`);
    line(22,kind&&choices[5]===2?'3/4 Rhythm: saved style':drum||choices[5]===2?'3/4 Rhythm: original':recordedXY?'3/4 Saved pitch/rhythm':grain?`3 ${grainRates[choices[2]]}  4 ${grainHeads[choices[3]]}`:`3/4 Rhythm T${choices[2]+1} ${choices[3]<0?'Recent':'C'+(choices[3]+1)}`);
    line(32,kind&&choices[4]===0?'5 Style length / 6 Original':drum?`5 ${choices[4]} bars 6 Lane view`:`5 ${choices[4]} bars  6 ${['Sequence','Fit pitch','Original','Event heads','Recorded XY'][choices[5]]}`);
    if(peekUntil&&preview&&!preview.startsWith('error:')){
        const [signature,duration,count,encoded]=preview.split('|');
        const notes=(encoded??'').split(';').filter(Boolean).map(note=>note.split(',').map(Number));
        const low=Math.min(...notes.map(note=>note[2])),span=Math.max(1,Math.max(...notes.map(note=>note[2]))-low);
        for(const [tick,gate,pitch,velocity] of notes){const left=Math.floor(tick*126/Number(duration));fill_rect(left,49-Math.round(9*(pitch-low)/span),Math.max(1,Math.min(127-left,Math.floor(gate*126/Number(duration)))),velocity>=96?3:1,1);}
        line(57,blendsAccents()?`${count} notes  Jog: ${accentLabel}`:`${count} notes | Sh7/8:A/B`);
    }else{
        line(43,`7 ${keep?'Keep weaving':'Own content'} / 8 Exit`);
        line(54,message|| (preview.startsWith('error:')?preview.slice(6):blendsAccents()?'Jog accents: '+accentLabel:'Sh 5/6 Save 7/8 Recall'));
    }
    return true;
}
