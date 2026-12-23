/** Scale Finding: track-neutral, silent modal key choice.
 * Family selection and piano/inline pitch-class evidence share the same key apply.
 * The persistent white reference-tonic COLUMN is independent of any track;
 * the chosen pad stays play-green and takes precedence over white.
 */
import { appState } from '../app/state.js';
import { seqState } from './state.js';
import { watchedTrack } from './watch.js';
import { keyboardState } from '../keyboard/state.js';
import { SCALES, FOLLOWER_SCALE_NAMES, FOLLOWER_KEYBOARD_SCALES } from '../scale-catalog.js';
import { portFor } from '../track/registry.js';
import { returnPreviousInputView } from './router-buttons.js';
import { sendPadLedFrame, cachedSetAnimLED, invalidateInputModeLeds } from './led-cache.js';
import { drawHeader } from '../renderer/header.js';
import { fontPrint, fontWidth } from '../font/index.js';
import { setPadPosition } from './pad-position.js';
import { seqToast } from './render.js';

export const SCALE_FINDING_WHITE = 120;
export const SCALE_FINDING_GREEN = 11; // Move's play-green family
const NOTE_NAMES = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'] as const;
const ROW_COLORS = [81,77,97,65] as const;
const ORIGINAL_FAMILIES = ['Major','Minor','Mel Min','Harm Min'] as const;
type ScaleDefinition = {name:string;degrees:number[]};
type Selection = {pad:number;tonic:number;scale:string;display:string;supported:boolean};
export type FinderLayout='family'|'piano'|'inline';
export type ScaleCandidate=Readonly<{tonic:number;name:string;scale:string;notes:readonly number[];conflicts:number;missing:number;score:number;compatible:boolean}>;
const FINDER_LAYOUTS:FinderLayout[]=['family','piano','inline'];
type CandidateKey=Pick<ScaleCandidate,'tonic'|'scale'>;
// Use the generated keyboard-to-engine mapping, including the two
// diminished scales. Equal pitch sets can have distinct native names.
const nativeScaleNames=new Map(FOLLOWER_KEYBOARD_SCALES.map((index,position)=>
    [SCALES[index].name,FOLLOWER_SCALE_NAMES[position]] as const));
// Ordered by increasing sRGB relative luminance using Schwung's pinned
// hardware palette: dim yellow -> amber -> orange -> bright red.
// Never use full yellow (#FADC3B): it is visually brighter than red.
// Physical Move calibration remains an acceptance test.
export const SCALE_EVIDENCE_PALETTE=[78,77,28,3,1] as const;
export function scaleEvidenceColor(strength:number):number{
    if(!Number.isFinite(strength)||strength<0.07)return 0; // no light for no evidence
    return SCALE_EVIDENCE_PALETTE[Math.min(4,Math.floor(Math.min(1,strength)*5))];
}
// White notes on the lower row, black keys on the row above. The last
// white C repeats as an octave marker. These two rows are duplicated:
// bottom pair = momentary evidence; upper pair = persistent toggles.
const PIANO_WHITE=[0,2,4,5,7,9,11,0];
const PIANO_BLACK=[1,3,-1,6,8,10,-1,-1];
const sevenNoteScales:ScaleDefinition[] = SCALES.filter(
    (scale:ScaleDefinition)=>scale.degrees.length===7);
const sameDegrees=(first:readonly number[],second:readonly number[]):boolean =>
    first.length===second.length&&first.every((offset,index)=>offset===second[index]);
const firstMatch=(degrees:readonly number[]):ScaleDefinition|undefined =>
    sevenNoteScales.find(candidate=>sameDegrees(candidate.degrees,degrees));
const clampMod=(value:number,period:number):number=>((value%period)+period)%period;

let enabled=false;
let referenceTonic=0;
let rowFamilies:string[]=[...ORIGINAL_FAMILIES];
let selectedPad=-1;
let committedPad=-1;
let armed=false;
let lastError='';
let finderLayout:FinderLayout='family';
let latchedNotes=0;
let heldNotes=0;
// Null follows the best match. A turn or tap chooses a native scale for
// the current tonic. Its position can change with every microphone frame.
let selectedScale:string|null=null;
let microphoneListening=false;
let microphoneAvailable=false;
let evidenceWindowMs=1800;
let microphoneChroma:number[]=Array(12).fill(0);
let lastEvidenceAt=0;
let nativeMicDiagnosticsOpen=false;
export type NativeMicDiagnostic={seq:number;rmsDbfs:number|null;peakDbfs:number|null;stalled:boolean};
let nativeMicDiagnostic:NativeMicDiagnostic={seq:-1,rmsDbfs:null,peakDbfs:null,stalled:false};
/** This is INPUT signal measurement, not chroma energy or detected key.
 * The native DSP worker publishes it through Movy's existing status poll. */
export function scaleNativeMicDiagnostic():NativeMicDiagnostic{
    return {...nativeMicDiagnostic};
}
export function noteScaleNativeMicDiagnostic(reading:NativeMicDiagnostic):void{
    if(!scaleFindingActive()||!Number.isSafeInteger(reading.seq)||reading.seq<0)return;
    if(reading.rmsDbfs!==null&&(!Number.isFinite(reading.rmsDbfs)||
        reading.rmsDbfs>0||reading.rmsDbfs< -95))return;
    if(reading.peakDbfs!==null&&(!Number.isFinite(reading.peakDbfs)||
        reading.peakDbfs>0||reading.peakDbfs< -95))return;
    nativeMicDiagnostic={...reading};
    if(nativeMicDiagnosticsOpen)appState.dirty=true;
}
export function setScaleNativeMicStalled():void{
    if(nativeMicDiagnostic.stalled)return;
    nativeMicDiagnostic.stalled=true;
    if(nativeMicDiagnosticsOpen)appState.dirty=true;
}
// Explicit per-note constraints survive microphone evidence clear.
// 0=Auto, 1=Require, -1=Exclude; only Copy changes the parent key.
export type NoteOverride=-1|0|1;
let noteOverrides:NoteOverride[]=Array(12).fill(0);
let overridePanel=false;
let overridePage=0;
// Only a touch without a turn can open a pane. K7 must also work while
// held over a pad, so keep its previous arm until the first turn or pad.
const finderTouches=new Map<number,'tap'|'turned'>();
let armedBeforeTouch=false;
function finderKnobTouch(slot:number,down:boolean):void{
    if(down){
        if(finderTouches.has(slot))return;
        if(slot===6){
            if(overridePanel||nativeMicDiagnosticsOpen)return;
            armedBeforeTouch=armed;
            armed=!armed;lastError='';appState.dirty=true;
        }
        finderTouches.set(slot,'tap');
        return;
    }
    const tapped=finderTouches.get(slot)==='tap';
    finderTouches.delete(slot);
    if(!tapped||slot===6)return;
    overridePanel=slot===4&&!overridePanel;
    nativeMicDiagnosticsOpen=slot===5&&!nativeMicDiagnosticsOpen;
    finderTouches.clear();
    armed=false;appState.dirty=true;
}
export function scaleNoteOverride(pitchClass:number):NoteOverride{
    return Number.isInteger(pitchClass)&&pitchClass>=0&&pitchClass<12?
        noteOverrides[pitchClass]:0;
}
export function setScaleNoteOverride(pitchClass:number,value:NoteOverride):boolean{
    if(!scaleFindingActive()||!Number.isInteger(pitchClass)||pitchClass<0||
       pitchClass>=12||![0,1,-1].includes(value))return false;
    if(noteOverrides[pitchClass]===value)return true;
    noteOverrides[pitchClass]=value;selectedScale=null;appState.dirty=true;return true;
}
export function resetScaleNoteOverrides():boolean{
    if(!scaleFindingActive())return false;
    noteOverrides.fill(0);selectedScale=null;appState.dirty=true;return true;
}
export function setScaleOverridePanel(open:boolean):boolean{
    if(!scaleFindingActive())return false;
    finderTouches.clear();
    armed=false;
    overridePanel=!!open;appState.dirty=true;return true;
}
const manualRequiredMask=():number=>noteOverrides.reduce<number>(
    (mask,value,note)=>value===1?mask|(1<<note):mask,0);
const manualExcludedMask=():number=>noteOverrides.reduce<number>(
    (mask,value,note)=>value===-1?mask|(1<<note):mask,0);
const livePads=new Set<number>();
/** Return a pitch class for the two playing rows and two latching rows. */
export function finderPadPitch(pad:number,layout:FinderLayout=finderLayout):number|null{
    if(!Number.isInteger(pad)||pad<0||pad>=32||layout==='family')return null;
    const row=Math.floor(pad/8),column=pad%8;
    const base=layout==='piano'?
        (row%2===0?PIANO_WHITE[column]:PIANO_BLACK[column]):
        ((row%2)*8+column<12?(row%2)*8+column:-1);
    return base<0?null:clampMod(base,12);
}
export function finderLayoutName():FinderLayout{return finderLayout;}
export function recentPhraseControlActive():boolean {
    return scaleFindingActive() && finderLayout!=='family' && !overridePanel && !nativeMicDiagnosticsOpen;
}

/** Add the selected track's buffered notes to the same editable piano keys as a pad tap. */
export function addRecentPhraseNotes():boolean {
    if (!recentPhraseControlActive()) return false;
    const track=watchedTrack();
    const response=typeof host_module_get_param==='function'
        ? host_module_get_param('capture_pitch_classes_'+track) : null;
    const mask=typeof response==='string' && /^\d{1,4}$/.test(response) ? Number(response) : -1;
    if (mask<=0 || mask>0xfff) {
        seqToast(mask===0 ? 'No melodic input on T'+(track+1) : 'Phrase history unavailable');
        return false;
    }
    if ((latchedNotes | mask)!==latchedNotes) selectedScale=null;
    latchedNotes |= mask;
    lastError='';
    seqToast('Added phrase from T'+(track+1));
    appState.dirty=true;
    return true;
}
export function setFinderLayout(layout:FinderLayout):boolean{
    if(!FINDER_LAYOUTS.includes(layout)||!scaleFindingActive())return false;
    if(finderLayout===layout)return true;
    finderTouches.delete(6);
    finderLayout=layout;livePads.clear();heldNotes=0;armed=false;selectedScale=null;
    sentColors.fill(-1);invalidateInputModeLeds();appState.dirty=true;
    return true;
}
export function setFinderTonic(tonic:number):boolean{
    if(!scaleFindingActive()||!Number.isInteger(tonic))return false;
    referenceTonic=clampMod(tonic,12);selectedScale=null;appState.dirty=true;return true;
}
/** Browser/host audio input submits normalized, bounded chroma; no audio
 * sampling is performed in Move's sequencer/audio callback. */
export function scaleMicrophoneAvailable():boolean{return microphoneAvailable;}
export function setScaleMicrophoneAvailable(available:boolean):void{
    microphoneAvailable=available;
    if(!available)microphoneListening=false;
    appState.dirty=true;
}
export function scaleMicrophoneListening():boolean{return microphoneListening&&scaleFindingActive();}
export function scaleMicrophoneIntent():boolean{return microphoneListening;}
export function setScaleMicrophoneListening(next:boolean):boolean{
    if(!scaleFindingActive()&&next)return false;
    if(next&&!microphoneAvailable){seqToast('Microphone unavailable');return false;}
    if(microphoneListening!==!!next){
        microphoneListening=!!next;lastEvidenceAt=0;appState.dirty=true;
    }
    return true;
}
export function scaleEvidenceWindowMs():number{return evidenceWindowMs;}
export function setScaleEvidenceWindowMs(value:number):boolean{
    if(!scaleFindingActive()||!Number.isFinite(value))return false;
    evidenceWindowMs=Math.max(120,Math.min(16000,Math.round(value)));
    appState.dirty=true;return true;
}
/** Bounded time-dependent EMA; microphone acquisition belongs to browser host,
 * not the Move audio callback. Only ingest while listening. */
export function ingestScaleChroma(values:readonly number[],now=Date.now()):boolean{
    if(!scaleMicrophoneListening()||values.length!==12||
       !Number.isFinite(now)||values.some(value=>!Number.isFinite(value)||value<0||value>1))return false;
    const delta=lastEvidenceAt===0?evidenceWindowMs:Math.max(1,Math.min(500,now-lastEvidenceAt));
    lastEvidenceAt=now;
    const weight=1-Math.exp(-delta/evidenceWindowMs);
    for(let index=0;index<12;index++){
        microphoneChroma[index]=Math.max(0,Math.min(1,
            microphoneChroma[index]*(1-weight)+values[index]*weight));
    }
    appState.dirty=true;return true;
}
export function clearScaleEvidence():void{
    latchedNotes=0;heldNotes=0;livePads.clear();microphoneChroma.fill(0);lastEvidenceAt=0;
    selectedScale=null;appState.dirty=true;
}
const PITCH_THRESHOLD=0.2;
function evidenceWeight(note:number,required:number):number{
    if(noteOverrides[note]===-1)return 0;
    if(required&(1<<note))return 1;
    return microphoneChroma[note]>=PITCH_THRESHOLD?microphoneChroma[note]:0;
}
// Move, Launchpad, the display and browser snapshots share one ranking.
// Compare actual inputs so a missed invalidation cannot yield a stale Copy.
let ranking:{tonic:number;manualNotes:number;excluded:number;evidence:number[];
    candidates:readonly ScaleCandidate[]}|undefined;
/** Rank existing catalog definitions. Never invent a mode or apply it
 * automatically. Exact compatible matches sort ahead of approximate matches. */
export function scaleFindingCandidates():readonly ScaleCandidate[]{
    const excluded=manualExcludedMask();
    const manualNotes=(latchedNotes|heldNotes|manualRequiredMask())&~excluded;
    if(ranking&&ranking.tonic===referenceTonic&&ranking.manualNotes===manualNotes&&
       ranking.excluded===excluded&&ranking.evidence.every((value,note)=>
           value===evidenceWeight(note,manualNotes)))return ranking.candidates;
    const evidence=Array.from({length:12},(_,note)=>evidenceWeight(note,manualNotes));
    const total=evidence.reduce((sum,value)=>sum+value,0);
    const candidates=SCALES.filter((entry:ScaleDefinition)=>nativeScaleNames.has(entry.name))
        .map((entry:ScaleDefinition)=>{
            const notes=entry.degrees.map(degree=>clampMod(referenceTonic+degree,12));
            const inSet=new Set(notes);
            let conflicts=0,covered=0;
            for(let note=0;note<12;note++)if(evidence[note]>0){
                if(inSet.has(note))covered+=evidence[note];
                else conflicts+=evidence[note];
            }
            const missing=notes.filter(note=>evidence[note]===0).length;
            // Manual selections are hard musical constraints. FFT peaks are
            // softer ranking evidence: room noise and harmonics must not make
            // every candidate impossible to apply.
            const compatible=Array.from({length:12},(_,note)=>note)
                .every(note=>(!(manualNotes&(1<<note))||inSet.has(note))&&
                    (!(excluded&(1<<note))||!inSet.has(note)));
            const tonicEvidence=evidence[referenceTonic]||0;
            const score=Math.round(100*(covered-4*conflicts+tonicEvidence*.04
                -(total>0?missing*.025:0)))/100;
            return Object.freeze({tonic:referenceTonic,name:entry.name,
                scale:nativeScaleNames.get(entry.name)!,notes:Object.freeze(notes),
                conflicts:Math.round(conflicts*100)/100,missing,score,compatible});
        }).sort((left,right)=>Number(right.compatible)-Number(left.compatible)
            ||right.score-left.score||left.missing-right.missing||left.name.localeCompare(right.name));
    ranking={tonic:referenceTonic,manualNotes,excluded,evidence,candidates:Object.freeze(candidates)};
    return ranking.candidates;
}
function candidatePosition(candidates:readonly ScaleCandidate[]):number{
    return selectedScale===null?0:candidates.findIndex(option=>option.scale===selectedScale);
}
export function selectScaleCandidate(choice:CandidateKey|null):boolean{
    if(!scaleFindingActive()||finderLayout==='family')return false;
    if(choice!==null&&(choice.tonic!==referenceTonic||!FOLLOWER_SCALE_NAMES.includes(choice.scale)))return false;
    selectedScale=choice?.scale??null;
    appState.dirty=true;
    return true;
}
export function scaleFindingEvidenceSnapshot(){
    const candidates=scaleFindingCandidates();
    const candidateIndex=candidatePosition(candidates);
    return {layout:finderLayout,latchedNotes,heldNotes,tonic:referenceTonic,
        nativeMicDiagnosticsOpen,nativeMicDiagnostic:scaleNativeMicDiagnostic(),
        noteOverrides:[...noteOverrides],manualRequired:manualRequiredMask(),
        manualExcluded:manualExcludedMask(),overridePanel,overridePage,
        listening:microphoneListening,available:microphoneAvailable,
        windowMs:evidenceWindowMs,chroma:[...microphoneChroma],
        candidateIndex,candidates,manualCandidate:selectedScale!==null,
        canApply:canApplyPreview(candidates[candidateIndex])};
}
const sentColors:number[]=Array(32).fill(-1);

export function scaleFindingEnabled():boolean{return enabled;}
export function scaleFindingActive():boolean{return enabled&&!seqState.sessionMode;}
export function setScaleFindingEnabled(next:boolean):void{
    if(enabled===next)return;
    finderTouches.clear();
    selectedScale=null;
    enabled=next;
    armed=false;livePads.clear();heldNotes=0;overridePanel=false;overridePage=0;
    nativeMicDiagnosticsOpen=false;
    nativeMicDiagnostic={seq:-1,rmsDbfs:null,peakDbfs:null,stalled:false};
    microphoneChroma.fill(0);microphoneListening=false;microphoneAvailable=false;lastEvidenceAt=0;
    sentColors.fill(-1);
    invalidateInputModeLeds();
    appState.dirty=true;
}
/** Physical pad shift is an input reference, not a key modulation. */
export function scaleTonicColumn():number{
    return keyboardState.columnOffset>=0&&keyboardState.columnOffset<=7?
        keyboardState.columnOffset:clampMod(keyboardState.columnOffset,7);
}
/** Pad notes ascend as seven scalar degrees plus an octave repeat.
 * Rows on the Move run bottom -> top, so the Major family is at the top. */
export function scalePadSelection(pad:number):Selection|null{
    if(!Number.isInteger(pad)||pad<0||pad>=32)return null;
    const familyIndex=3-Math.floor(pad/8);
    const family=sevenNoteScales.find(item=>item.name===rowFamilies[familyIndex]);
    if(!family)return null;
    const column=pad%8;
    const degree=clampMod(column-keyboardState.columnOffset,7);
    const relativeRoot=family.degrees[degree];
    const degrees=family.degrees.map(note=>clampMod(note-relativeRoot,12)).sort((left,right)=>left-right);
    const matched=firstMatch(degrees);
    const tonic=clampMod(referenceTonic+relativeRoot,12);
    return {
        pad,tonic,scale:matched?nativeScaleNames.get(matched.name)??matched.name:'',
        display:NOTE_NAMES[tonic]+' '+(matched?.name??'mode '+String(degree+1)),
        supported:!!matched
    };
}
/** Drop only the auditioned scale and armed gesture; do not change the parent key. */
export function clearScaleFindingPreview():boolean {
    if(!scaleFindingActive())return false;
    const changed=scaleFindingCanClear();
    finderTouches.clear();
    selectedPad=-1;armed=false;lastError='';clearScaleEvidence();
    appState.dirty=true;
    return changed;
}
/** Ready to materialize the displayed key through the existing HB Apply path. */
function canApplyPreview(candidate?:ScaleCandidate):boolean{
    if(!scaleFindingActive())return false;
    if(finderLayout==='family')return !!scalePadSelection(selectedPad)?.supported;
    return !!candidate?.compatible&&(!!(latchedNotes|heldNotes)||noteOverrides.some(mode=>mode!==0)||
        microphoneChroma.some(value=>value>=PITCH_THRESHOLD));
}
export function scaleFindingCanApply():boolean {
    if(!scaleFindingActive()||finderLayout==='family')return canApplyPreview();
    const candidates=scaleFindingCandidates();
    return canApplyPreview(candidates[candidatePosition(candidates)]);
}
export function scaleFindingCanClear():boolean {
    return scaleFindingActive()&&(selectedPad>=0||armed||lastError!==''||selectedScale!==null||
        latchedNotes!==0||heldNotes!==0||microphoneChroma.some(value=>value>0));
}
/** Copy applies exactly the preview the user selected; no recorded MIDI. */
export function commitScaleFindingPreview(expected?:CandidateKey|null):boolean {
    if(!scaleFindingActive())return false;
    if(finderLayout!=='family'){
        const candidates=scaleFindingCandidates();
        const candidate=candidates[candidatePosition(candidates)];
        // A page can still be showing the previous frame. Never substitute
        // another key between a browser tap and its dispatch to the engine.
        if(expected!==undefined&&(!expected||expected.tonic!==candidate?.tonic||
            expected.scale!==candidate?.scale)){
            seqToast('Match changed');return false;
        }
        if(!canApplyPreview(candidate)){
            seqToast('No compatible scale');return false;
        }
        return applyScaleFindingKey(candidate.tonic,candidate.scale,candidate.name);
    }
    if(expected!==undefined&&expected!==null)return false;
    const choice=scalePadSelection(selectedPad);
    if(!choice){seqToast('Choose a scale');return false;}
    if(!choice.supported){seqToast('Scale not supported');return false;}
    return applyScaleFindingKey(choice.tonic,choice.scale,choice.display,selectedPad);
}

/** Shared conductor-only Set Live Key operation for every Finder layout. */
function applyScaleFindingKey(tonic:number,scale:string,display:string,pad=-1):boolean{
    const port=portFor(0);
    const tonicWritten=port.setParam('midi_fx1:key_center_tonic',NOTE_NAMES[tonic]);
    const scaleWritten=tonicWritten!==false&&port.setParam('midi_fx1:key_center_explicit_scale',scale);
    const applied=scaleWritten!==false&&port.setParam('midi_fx1:key_center_apply','Apply');
    if(tonicWritten===false||scaleWritten===false||applied===false){
        lastError='Key apply failed';seqToast(lastError);return false;
    }
    finderTouches.delete(6);
    committedPad=pad;armed=false;lastError='';seqToast(display);appState.dirty=true;
    return true;
}
function updateHeldNotes():void{
    heldNotes=0;
    for(const pad of livePads){
        const note=finderPadPitch(pad);
        if(note!==null)heldNotes|=1<<note;
    }
}
/** Piano/Inline: momentary lower rows, latched upper rows.
 * K7 arms the next pitch-class pad as reference tonic. */
function pianoPad(pad:number,down:boolean):boolean{
    const note=finderPadPitch(pad);
    if(note===null)return true; // Empty black-key positions are inert.
    if(!down){livePads.delete(pad);updateHeldNotes();appState.dirty=true;return true;}
    finderTouches.delete(6);
    if(armed){
        setFinderTonic(note);armed=false;seqToast('Tonic '+NOTE_NAMES[note]);return true;
    }
    if(pad>=16){latchedNotes^=1<<note;selectedScale=null;}
    else {livePads.add(pad);updateHeldNotes();}
    appState.dirty=true;
    return true;
}
export function selectScaleFindingPad(pad:number):boolean{
    if(!scaleFindingActive())return false;
    if(finderLayout!=='family')return pianoPad(pad,true);
    const chosen=scalePadSelection(pad);
    if(!chosen)return false;
    finderTouches.delete(6);
    selectedPad=pad;lastError='';
    if(armed){
        if(!chosen.supported){
            lastError='Unmapped mode';
            seqToast('Scale not in HB catalog');
        }else{
            applyScaleFindingKey(chosen.tonic,chosen.scale,chosen.display,pad);
        }
    }
    appState.dirty=true;
    return true;
}
/** No track-colored feedback: the reference tonic is always white. */
export function scaleFindingColors():number[]{
    if(finderLayout!=='family')return Array.from({length:32},(_,pad)=>{
        const pitch=finderPadPitch(pad);
        if(pitch===null)return 0;
        if(pitch===referenceTonic)return SCALE_FINDING_WHITE;
        if(noteOverrides[pitch]===1)return SCALE_FINDING_GREEN;
        if(noteOverrides[pitch]===-1)return 97;
        if((latchedNotes|heldNotes)&(1<<pitch))return SCALE_FINDING_GREEN;
        // Audio evidence is advisory; use existing palette instead of per-frame
        // high-frequency custom RGB packets and preserve the tonic priority.
        // Nonselected notes with no pitch energy are truly black.
        return scaleEvidenceColor(microphoneChroma[pitch]);
    });
    const tonic=scaleTonicColumn();
    return Array.from({length:32},(_,pad)=>{
        if(pad===selectedPad)return SCALE_FINDING_GREEN;
        if(pad%8===tonic)return SCALE_FINDING_WHITE;
        const pitch=scalePadSelection(pad)?.tonic;
        // Family row identities stay on K1–K4 and screen labels. Pad
        // color exclusively expresses pitch evidence (apart from tonic /
        // selected-pad markers), so silence can actually look black.
        return pitch===undefined?0:scaleEvidenceColor(microphoneChroma[pitch]);
    });
}
/** Acknowledged 32-pad frame, preserving rejects for retry. */
export function paintScaleFinding(force=false):boolean{
    if(!scaleFindingActive())return false;
    if(force)sentColors.fill(-1);
    const desired=scaleFindingColors();
    const changes=desired.flatMap((color,index)=>
        sentColors[index]===color?[]:[{note:68+index,color}]);
    for(const delivered of sendPadLedFrame(changes))sentColors[delivered.note-68]=delivered.color;
    return desired.every((color,index)=>sentColors[index]===color);
}
export function paintScaleFindingSteps():boolean{
    if(!scaleFindingActive())return false;
    // A tap of K5 opens manual overrides; K6 opens input diagnostics.
    if(overridePanel){
        for(let knob=0;knob<8;knob++){
            const note=overridePage*6+knob;
            const color=knob<6?(noteOverrides[note]===1?SCALE_FINDING_GREEN:
                noteOverrides[note]===-1?97:79):
                knob===6?123:SCALE_FINDING_WHITE;
            cachedSetAnimLED(knob,color,color,0);
            cachedSetAnimLED(71+knob,color,color,0,true);
        }
        return true;
    }
    // K5 tap opens overrides; K6 tap opens diagnostics / turns window.
    for(let knob=0;knob<8;knob++){
        const color=finderLayout!=='family'?
            (knob===0&&recentPhraseControlActive()?123:knob===4?SCALE_FINDING_GREEN:knob===5?(nativeMicDiagnosticsOpen?SCALE_FINDING_WHITE:123):knob===6?(armed?SCALE_FINDING_GREEN:123):knob===7?SCALE_FINDING_WHITE:0):
            knob<4?ROW_COLORS[knob]:knob===4?SCALE_FINDING_GREEN:knob===5?(nativeMicDiagnosticsOpen?SCALE_FINDING_WHITE:123):
            knob===6?(armed?SCALE_FINDING_GREEN:123):knob===7?SCALE_FINDING_WHITE:0;
        cachedSetAnimLED(knob,color,color,0);
        cachedSetAnimLED(71+knob,color,color,0,true);
    }
    // The shared button pass already owns Copy, including in overrides.
    return true;
}
const shorten=(value:string):string=>{
    let text=value;
    while(text&&fontWidth(text)>126)text=text.slice(0,-1);
    return text;
};
export function renderScaleFinding():void{
    if(!scaleFindingActive())return;
    clear_screen();
    drawHeader('Scale Finding',NOTE_NAMES[referenceTonic]);
    if(nativeMicDiagnosticsOpen){
        const mic=nativeMicDiagnostic;
        const levelText=(level:number|null):string=>
            level===null?'No reading':String(Math.round(level))+' dBFS';
        const available=microphoneAvailable?'Host audio ready':'Host audio unavailable';
        const listening=microphoneListening?'Sample ON':'Sample OFF';
        let inputStatus:string;
        if(!microphoneListening)inputStatus='Input: stopped';
        else if(mic.stalled)inputStatus='Input: stale / no analysis';
        else if(mic.seq<0)inputStatus='Input: collecting...';
        else if(mic.rmsDbfs===null||mic.rmsDbfs< -54)inputStatus='Input: quiet / below gate';
        else if(microphoneChroma.every(value=>value<0.15))inputStatus='Input: audio, no pitch';
        else inputStatus='Input: pitch evidence';
        fontPrint(2,12,shorten(available),1);
        fontPrint(2,22,shorten(listening+' / frame '+Math.max(0,mic.seq)),1);
        fontPrint(2,32,shorten('RMS '+levelText(mic.rmsDbfs)),1);
        fontPrint(2,42,shorten('Peak '+levelText(mic.peakDbfs)),1);
        fontPrint(2,52,shorten(inputStatus),1);
        return;
    }
    if(overridePanel){
        fontPrint(2,12,shorten('Note overrides '+(overridePage+1)+'/2'),1);
        for(let knob=0;knob<6;knob++){
            const note=overridePage*6+knob;
            const label=noteOverrides[note]===1?'Require':
                noteOverrides[note]===-1?'Exclude':'Auto';
            fontPrint(2,20+knob*6,shorten('K'+(knob+1)+' '+NOTE_NAMES[note]+': '+label),1);
        }
        fontPrint(2,57,shorten('K7 Page  K5 tap Back'),1);
        return;
    }
    if(finderLayout!=='family'){
        const candidates=scaleFindingCandidates();
        const selectedCandidate=candidatePosition(candidates);
        fontPrint(2,12,shorten(finderLayout.toUpperCase()+' '+NOTE_NAMES[referenceTonic]+
            (selectedScale===null?'  Auto':'  Chosen')),1);
        const required=latchedNotes|heldNotes|manualRequiredMask();
        const evidence=Array.from({length:12},(_,note)=>evidenceWeight(note,required)>0?NOTE_NAMES[note]:'')
            .filter(Boolean).join(' ');
        fontPrint(2,22,shorten('Notes: '+(evidence||'none')),1);
        for(let index=0;index<2;index++){
            const option=candidates[selectedCandidate+index];
            if(option)fontPrint(2,33+index*10,
                shorten((index===0?'> ':'  ')+NOTE_NAMES[option.tonic]+' '+
                    option.name+(option.compatible?'':' !')),1);
        }
        fontPrint(2,55,shorten(lastError||(armed?'K7: choose tonic':
            'K1 phrase K6 '+(evidenceWindowMs/1000).toFixed(1)+'s K7 sel')),1);
        return;
    }
    for(let index=0;index<4;index++){
        const rowColorLabel=String(index+1)+' '+rowFamilies[index];
        fontPrint(2,12+index*10,shorten(rowColorLabel),1);
    }
    const current=scalePadSelection(selectedPad);
    const footer=lastError||(
        current?(armed?'ARM '+current.display:current.display+(selectedPad===committedPad?' SET':'')):
            armed?'ARM: press pad':'K7: arm, K8: tonic');
    fontPrint(2,55,shorten(footer),1);
}
export function scaleFindingMidi(data:number[]):boolean{
    if(!scaleFindingActive())return false;
    const [status,key,value]=data,type=status&240;
    if((type===144||type===128||type===160)&&key>=68&&key<100){
        if(type===160)return true;
        if(finderLayout!=='family')pianoPad(key-68,type===144&&value>0);
        else if(type===144&&value>0)selectScaleFindingPad(key-68);
        return true; // No instrument MIDI or clip edits in any layout.
    }
    if((type===144||type===128)&&key<8){
        if(key>=4&&key<=6)finderKnobTouch(key,type===144&&value>0);
        if(type===144&&value>0&&key===0&&recentPhraseControlActive())addRecentPhraseNotes();
        return true;
    }
    if(type!==176)return false;
    if(value&&key>=75&&key<=77&&finderTouches.get(key-71)==='tap'){
        finderTouches.set(key-71,'turned');
        if(key===77){armed=armedBeforeTouch;appState.dirty=true;}
    }
    if(nativeMicDiagnosticsOpen){
        // The diagnostic is observational: no encoder turns edit, record,
        // apply, or reconfigure the Move's microphone routing.
        if((key>=71&&key<=78)||key===14)return true;
    }
    if(overridePanel){
        const direction=value<64?value:value-128;
        if(key>=71&&key<=76&&direction){
            const note=overridePage*6+(key-71);
            const options:NoteOverride[]=[-1,0,1];
            const index=options.indexOf(noteOverrides[note]);
            setScaleNoteOverride(note,options[Math.max(0,Math.min(2,index+Math.sign(direction)))]);
            return true;
        }
        if(key===77&&direction){
            overridePage=Math.max(0,Math.min(1,overridePage+Math.sign(direction)));
            appState.dirty=true;return true;
        }
        if(key===78&&direction){setFinderTonic(referenceTonic+direction);return true;}
        if((key>=71&&key<=78)||key===14)return true;
    }
    if(key===75){
        const direction=value<64?value:value-128;
        if(direction)setFinderLayout(FINDER_LAYOUTS[clampMod(FINDER_LAYOUTS.indexOf(finderLayout)+Math.sign(direction),FINDER_LAYOUTS.length)]);
        return true;
    }
    if(key===76){
        const direction=value<64?value:value-128;
        if(direction){
            setScaleEvidenceWindowMs(evidenceWindowMs*
                (direction>0?Math.pow(1.25,Math.abs(direction)):Math.pow(0.8,Math.abs(direction))));
            seqToast('Window '+(evidenceWindowMs/1000).toFixed(1)+'s');
        }
        return true;
    }
    if(key===77&&finderLayout!=='family'){
        const direction=value<64?value:value-128;
        if(direction){
            const candidates=scaleFindingCandidates();
            const next=clampMod(candidatePosition(candidates)+Math.sign(direction),candidates.length);
            if(candidates.length)selectScaleCandidate(candidates[next]);
        }
        return true;
    }
    if(key>=71&&key<=74){
        if(finderLayout!=='family')return true;
        const row=key-71,direction=value<64?value:value-128;
        if(direction){
            const current=sevenNoteScales.findIndex(scale=>scale.name===rowFamilies[row]);
            rowFamilies[row]=sevenNoteScales[clampMod(current+direction,sevenNoteScales.length)].name;
            selectedPad=-1;committedPad=-1;appState.dirty=true;
        }
        return true;
    }
    if(key===78){
        const direction=value<64?value:value-128;
        setFinderTonic(referenceTonic+direction);
        selectedPad=-1;committedPad=-1;appState.dirty=true;
        return true;
    }
    if(key===77||key===75||key===76||key===14)return true;
    if(key===62||key===63){
        if(value)setPadPosition(keyboardState.columnOffset+(key===63?1:-1));
        return true;
    }
    if(key===51){
        if(value)returnPreviousInputView();
        return true;
    }
    return false;
}
export function scaleFindingSnapshot(){
    return {active:scaleFindingActive(),referenceTonic,rowFamilies:[...rowFamilies],
        tonicColumn:scaleTonicColumn(),selectedPad,committedPad,armed,error:lastError,
        ...scaleFindingEvidenceSnapshot()};
}
