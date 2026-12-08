/** Native sequencer state is authoritative; use the existing Joint panel UI. */
import { seqCmdFlush, engineReady } from './engine.js';
import { beginEdit, CLOSE } from '../undo/group.js';
import { seqEdit } from '../undo/record.js';
const fields=['enabled','pitch_track','pitch_slot','rhythm_track','rhythm_slot','alignment','expression_track','expression_slot','instrument_track','instrument_slot','hb_render_track','hb_render_slot','note_ops_track','note_ops_slot','grid_holds_track','grid_holds_slot','gesture_track','gesture_slot','expression_alignment','instrument_alignment','rhythm_pitch','rhythm_amount','instrument_read','hb_render_read','instrument_driver','hb_render_driver','head_mode','head_first_offset','head_second_offset','head_first_driver','head_second_driver','head_capture','head_spray','head_seed','duck_depth','duck_release','rhythm_answer'];
const names=['Source Weaving','Pitch Source','Pitch Clip','Rhythm Source','Rhythm Clip','Alignment','Expression Source','Expression Clip','Instrument Source','Instrument Clip','HB Render Source','HB Render Clip','Note Ops Source','Note Ops Clip','Grid Holds Source','Grid Holds Clip','Gesture Source','Gesture Clip','Expression Alignment','Instrument Alignment','Rhythm Lane','Follow Amount','Instrument Read','HB Render Read','Instrument Position','HB Render Position','Head Pattern','Head 1 Offset','Head 2 Offset','Head 1 Position','Head 2 Position','Record Head XY','Spray Radius','Spray Seed','Duck Depth %','Duck Release','Rhythm Relation'];
// Common assignments first; the stored value is always the actual raw note.
// Every note remains selectable for custom kits, without another mode/knob.
const commonRhythmNotes=[36,38,42,46,39,49,51];
const rhythmNotes=[-1,...commonRhythmNotes,...Array.from({length:128},(_,pitch)=>pitch).filter(pitch=>!commonRhythmNotes.includes(pitch))];
const rhythmNames:Record<number,string>={36:'Kick 36',38:'Snare 38',42:'Closed Hat 42',46:'Open Hat 46',39:'Clap 39',49:'Crash 49',51:'Ride 51'};
const rhythmChoices=rhythmNotes.map(pitch=>pitch<0?'All':rhythmNames[pitch]??'Note '+pitch);
const positionChoices=['Clock','Input 1','Input 2',...Array.from({length:16},(_,index)=>'Field '+(index+1)),'Recorded X','Recorded Y'];
const choices=[['Off','On'],['Own',...Array.from({length:16},(_,index)=>String(index+1))],
    Array.from({length:8},(_,index)=>String(index+1)),
    ['Own',...Array.from({length:16},(_,index)=>String(index+1))],
    Array.from({length:8},(_,index)=>String(index+1)),['Sequential','Timeline','Fit to Window','Event Heads'],
    ['Own',...Array.from({length:16},(_,index)=>String(index+1))],
    Array.from({length:8},(_,index)=>String(index+1)),
    ['Own',...Array.from({length:16},(_,index)=>String(index+1))],
    Array.from({length:8},(_,index)=>String(index+1)),
    ['Own',...Array.from({length:16},(_,index)=>String(index+1))],
    Array.from({length:8},(_,index)=>String(index+1)),
    ['Own',...Array.from({length:16},(_,index)=>String(index+1))],
    Array.from({length:8},(_,index)=>String(index+1)),
    ['Own',...Array.from({length:16},(_,index)=>String(index+1))],
    Array.from({length:8},(_,index)=>String(index+1)),
    ['Own',...Array.from({length:16},(_,index)=>String(index+1))],
    Array.from({length:8},(_,index)=>String(index+1)),['Timeline','Fit to Window'],['Timeline','Fit to Window'],rhythmChoices,[],['Step','Linear'],['Step','Linear'],positionChoices,positionChoices,
    ['Single','+ Reverse','+ PingPong','+ Forward'],...Array.from({length:2},()=>Array.from({length:16},(_,offset)=>String(offset))),positionChoices,positionChoices,['Off','On'],[],[],[],['1/16','1/8','1/4','1/2','1 bar'],['Follow','Answer Offbeats']];
export const sourceKeys=(role:number):string[]=>fields.map(field=>'joint_source_'+role+'_'+field);
const numericMax:Record<number,number>={21:100,32:8,33:127,34:100};
export const sourceParameters=[0,1,2,3].flatMap(role=>sourceKeys(role).map((key,index)=>{
    const common={key,name:names[index],short_name:names[index],access:'readwrite' as const};
    return index in numericMax
        ? {...common,type:'int' as const,options:undefined,min:0,max:numericMax[index],step:1,default:index===21?100:0}
        : {...common,type:'enum' as const,options:choices[index],options_as_string:true,default:choices[index][index===35?2:0]};
}));
function identity(base:number,key:string):{actor:number;field:number}|null {
    const match=/^joint_source_([0-3])_(.+)$/.exec(key);
    if(!match)return null;
    const field=fields.indexOf(match[2]);return field<0?null:{actor:base+Number(match[1]),field};
}
function read(actor:number):number[] {
    const value=typeof host_module_get_param==='function'?host_module_get_param('source_route_'+actor):null;
    const values=String(value??'').trim().split(/\s+/).map(Number);
    if(values.length===7)values.push(-1,-1);
    if(values.length===9)values.push(-1,-1);
    if(values.length===11)values.push(-1,-1);
    if(values.length===13)values.push(-1,-1);
    if(values.length===15)values.push(-1,-1);
    if(values.length===17)values.push(-1,-1);
    if(values.length===19)values.push(0);
    if(values.length===20)values.push(0);
    if(values.length===21)values.push(-1);
    if(values.length===22)values.push(100);
    if(values.length===23)values.push(0);
    if(values.length===24)values.push(0);
    if(values.length===25)values.push(0);
    if(values.length===26)values.push(0);
    if(values.length===27)values.push(1); // +Reverse default in Event Heads
    if(values.length===28)values.push(0);
    if(values.length===29)values.push(0);
    if(values.length===30)values.push(0);
    if(values.length===31)values.push(0);
    if(values.length===32)values.push(0);
    if(values.length===33)values.push(0,0);
    if(values.length===35)values.push(0,2);
    if(values.length===37)values.push(0);
    return values.length===38&&values.every(Number.isFinite)?values:[actor,0,-1,-1,-1,-1,0,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,0,0,-1,100,0,0,0,0,1,0,0,0,0,0,0,0,0,2,0];
}
export function sourcePanelGet(base:number,key:string):string|null {
    const target=identity(base,key);if(!target)return null;
    const values=read(target.actor);const field=target.field;
    const raw=values[field+1];
    if(field in numericMax)return String(raw);
    const index=field===20?rhythmNotes.indexOf(raw):field===1||field===3||field===6||field===8||field===10||field===12||field===14||field===16?raw+1:field===2||field===4||field===7||field===9||field===11||field===13||field===15||field===17?Math.max(0,raw):raw;
    return choices[field][index]??choices[field][0];
}
export function sourcePanelSet(base:number,key:string,value:string):boolean {
    const target=identity(base,key);if(!target)return false;
    const field=target.field;
    const selected=field in numericMax?Number(value):choices[field].indexOf(value);
    if(!Number.isInteger(selected)||selected<0||(field in numericMax&&selected>numericMax[field])||value.trim()==='')return true;
    if(!engineReady())return true;
    const values=read(target.actor);
    if(field===1||field===3||field===6||field===8||field===10||field===12||field===14||field===16){values[field+1]=selected-1;values[field+2]=selected===0?-1:Math.max(0,values[field+2]);}
    else if(field===2||field===4||field===7||field===9||field===11||field===13||field===15||field===17){if(values[field]===-1)return true;values[field+1]=selected;}
    else values[field+1]=field===20?rhythmNotes[selected]:selected;
    beginEdit({key:'source-'+target.actor+'-'+field,verb:'Source Weaving',target:'Track '+(target.actor+1),close:CLOSE.IDLE,seq:true});
    // Keep compact legacy routes when optional controls are at their defaults.
    if(values[37]===0)values.length=37;
    if(values.length===37&&values[35]===0&&values[36]===2)values.length=35;
    if(values.length===35&&values[33]===0&&values[34]===0)values.length=33;
    if(values.length===33&&values[32]===0)values.length=32;
    if(values.length===32&&values[30]===0&&values[31]===0)values.length=30;
    if(values[6]!==3&&values[27]===1&&values[28]===0&&values[29]===0&&values.length===30){
        values.length=27;
        if(values[25]===0&&values[26]===0){
            values.length=25;
            if(values[23]===0&&values[24]===0)values.length=23;
        }
    }
    seqEdit('source '+values.join(' '));seqCmdFlush();return true;
}
