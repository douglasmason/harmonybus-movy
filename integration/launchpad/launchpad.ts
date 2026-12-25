/** A dedicated external input surface follows Movy's selected track and layout. */
import { modeButtonColor, modeActionDescriptors } from '../seq/mode-buttons.js';
import { WHITE_DIM, WHITE_BRIGHT, C_WHITE, C_LIGHTGREY, C_GREEN, C_REC_RED } from '../seq/colors.js';
import { claimSurface, claimChannel } from './claims.js';
import { surfaceInput } from './input.js';
import { gridActive, gridEnabled, gridColors, gridPad, gridPressure, gridNavigate,
    gridEraseActive, gridSurfaceControl, releaseGridSource } from '../seq/grid.js';
import { fieldActive, fieldColors, fieldPad, fieldPressure, fieldXYAvailable, fieldXYActive,
    fieldEraseActive, toggleFieldXY, clearFieldOutput, releaseFieldSource } from '../seq/field-play.js';
import { cloudSurfaceActive, cloudColors, cloudPad, cloudPadPressure, releaseCloud } from '../seq/cloud-surface.js';
import { appState } from '../app/state.js';
import { keyboardState, baseNoteFor } from '../keyboard/state.js';
import { buildPadMap, isPianoLayout } from '../keyboard/layouts.js';
import { parseHarmonySnapshot, withSurfacePreview, harmonyPadColor, harmonyApproachColor,
    harmonyPlaybackColor, harmonyPadPlaying, pianoApproachIdentity, withHarmonyPadFrame,
    withSteadyHarmonyLights, matchingMovePreview } from '../keyboard/harmony-pads.js';
import type { HarmonySnapshot } from '../keyboard/harmony-pads.js';
import { FOLLOWER_KEYBOARD_SCALES } from '../scale-catalog.js';
import { markUiStateDirty } from '../seq/ui-dirty.js';
import { PAD_PALETTE } from '../keyboard/pad-palette.js';
import { chainInstance } from '../track/ref.js';
import { portFor } from '../track/registry.js';
import { flagValue } from '../seq/flags.js';
import { seqCmd, seqCmdFlush, engineReady } from '../seq/engine.js';
import { sessionReady } from '../seq/set-session.js';
import { seqState } from '../seq/state.js';
import { addRecentPhraseNotes, recentPhraseControlActive } from '../seq/scale-finding.js';
import { motifAction, motifEditorFor } from '../renderer/hb-motif.js';
import { seqToast } from '../seq/render.js';
import { buildSurfaceCells, launchpadIndex, launchpadNote, legacyColor, previewPayload, sysexPackets, surfaceFirstRow, LAUNCHPAD_PROFILES } from './protocol.js';
import type { LaunchpadModel, SurfaceCell } from './protocol.js';

import { schwungPageFor } from '../renderer/schwung-grid.js';
import { beginSurfaceControl, toggleSurfaceLatch, surfaceControlLights } from './controls.js';
import type { Release, ControlLight } from './controls.js';

// A host flip replaces the track registry. Keep the original direct port
// until finger-up. The engine already remembers ownership for queued pads.
type Owner = { track: number; pitch: number; directPort: ReturnType<typeof portFor> | null };
type Bank = { cells: SurfaceCell[]; view: HarmonySnapshot | null; payload: string };
const held = new Map<number, Owner>();
const controls = new Map<number, Release | null>();
let modifier = false;
let controlLights: ControlLight[] | null = null;
// Tracks 1–4 can point to two different destinations within the same Set.
const visited = new Map<string, ReturnType<typeof portFor>>();
let destination = '';
/** Shared queue retains source-local cancellation and engine-owned note identity. */
export function flushLaunchpadInput(): boolean { return surfaceInput.flush(); }
function queueInput(status: number, note: number, value: number, owner: Owner, shift = 0, row = -1): void {
    if (surfaceInput.enqueue(0, { track: owner.track, status, note, pitch: owner.pitch,
        value, shift, row, full: Number(seqState.fullVelocity) })) return;
    // Overflow cancels native notes only. Direct MIDI notes still need their physical releases.
    for (const [index, pending] of held) if (!pending.directPort) held.delete(index);
}
let frameReady = false, sampleBank = 0;
let approachEnabled = false;
const pendingViews: (HarmonySnapshot | null)[] = [null, null];
const banks: Bank[] = [0, 1].map(() => ({ cells: [], view: null, payload: '' }));
let model: LaunchpadModel | 0 = 0, configured = false, track = -1;
let sampledAt = -Infinity, ledAt = -Infinity, layoutSignature = '', scan = 0;
let recoverAt = Infinity, ledReadyAt = -Infinity;
// 64 pads + 8 top operation keys + dedicated latch + 7 right-side actions.
const ledCache: number[] = new Array(80).fill(-1);
// Bottom to top: Session, Back, Sample, Mute, Loop, X, Copy.
const sideToMoveCc = [50, 51, 118, 88, 58, 119, 60] as const;
const sideHeld = new Set<number>();
// Set by the canonical MIDI router after it initializes. No eager import of
// midi/router from the surface: that would evaluate MovePads before bootstrap.
let forwardModeAction: ((data: number[]) => void) | null = null;
export function setLaunchpadActionForwarder(dispatch: (data: number[]) => void): void { forwardModeAction = dispatch; }
function routeModeAction(cc: number, value: number): void { forwardModeAction?.([176, cc, value]); }
const rightCc = (slot: number): number => 19 + slot * 10;
function releaseRightActions(): void {
    for (const slot of sideHeld) routeModeAction(sideToMoveCc[slot], 0);
    sideHeld.clear();
}

let initialization: number[][] = [];
let previewFrozen = false;
export type LaunchpadIsolation = 'off' | 'route' | 'preview' | 'led';
let isolation: LaunchpadIsolation | null = null;
const isolationMetrics = { reads: 0, waitMs: 0, packets: 0, refusals: 0 };
/** Temporary workload override; the saved Launchpad setting is never changed. */
export function setLaunchpadIsolation(mode: LaunchpadIsolation | null): void {
    if (mode === isolation) return;
    unloadLaunchpad(); isolation = mode;
    Object.assign(isolationMetrics, { reads: 0, waitMs: 0, packets: 0, refusals: 0 });
}
export function launchpadIsolationMetrics(): typeof isolationMetrics { return { ...isolationMetrics }; }
/** Temporary diagnostic override. Does not alter the saved surface setting. */
export function setLaunchpadPreviewFrozen(frozen: boolean): void {
    if (previewFrozen === frozen) return;
    previewFrozen = frozen;
    sampledAt = -Infinity;
    pendingViews.fill(null);
}
export function launchpadPreviewFrozen(): boolean { return previewFrozen; }
export function launchpadAvailable(): boolean {
    return configured && flagValue('hblaunchpad') === model && globalThis.overtakeParked !== true;
}
export function launchpadPreviewReady(): boolean {
    return launchpadAvailable() && frameReady && initialization.length === 0;
}
let profile: (typeof LAUNCHPAD_PROFILES)[LaunchpadModel] = LAUNCHPAD_PROFILES[1];

function send(packets: number[]): boolean {
    const accepted = typeof move_midi_external_send === 'function' && move_midi_external_send(packets) === true;
    if (isolation) { if (accepted) isolationMetrics.packets += packets.length / 4; else isolationMetrics.refusals++; }
    return accepted;
}

function hasDirectAlias(port: ReturnType<typeof portFor>, pitch: number): boolean {
    // A round trip between hosts can recreate the same physical port.
    for (const other of held.values()) {
        if (other.track === port.track.index && other.pitch === pitch &&
            other.directPort?.track.kind === port.track.kind) return true;
    }
    return false;
}

function release(index: number): void {
    const owner = held.get(index);
    if (!owner) return;
    held.delete(index);
    // Aliases in inline/piano layouts keep the note until their last physical release.
    if (!owner.directPort || hasDirectAlias(owner.directPort, owner.pitch)) return;
    owner.directPort.sendMidi(0x80, owner.pitch, 0);
    seqCmd(`nof ${owner.track} ${owner.pitch}`);
}

/** Cancel owned input first; report whether the shared transport drained. */
export function releaseLaunchpad(): boolean {
    releaseCloud('launchpad');
    releaseFieldSource('launchpad');
    releaseGridSource('launchpad');
    surfaceInput.release(0);
    for (const index of [...held.keys()]) release(index);
    for (const releaseControl of controls.values()) releaseControl?.(true);
    controls.clear(); releaseRightActions(); modifier = false;
    if (engineReady()) seqCmdFlush();
    return flushLaunchpadInput();
}

function resetLaunchpadLayout(): void {
    visited.clear();
    track = -1; layoutSignature = ''; sampledAt = -Infinity;
    frameReady = false; sampleBank = 0; pendingViews.fill(null);
    destination = ''; controlLights = null; approachEnabled = false;
    banks.forEach(bank => { bank.cells = []; bank.view = null; bank.payload = ''; });
}

/** Discard pending onsets before the engine takes the next Set. The USB
 * profile stays connected, but even an identical keyboard needs fresh banks. */
export function resetLaunchpadForSet(): void {
    if (!configured) return;
    releaseLaunchpad();
    resetLaunchpadLayout();
}

/** Undo only the channel claim owned here; other channel remaps are untouched. */
export function unloadLaunchpad(): boolean {
    setLaunchpadPreviewFrozen(false);
    const inputReady = releaseLaunchpad();
    for (const port of visited.values()) port.setParam('midi_fx1:surface_enabled', '0');
    resetLaunchpadLayout();
    if (configured) {
        claimChannel(0, 0, -1);
        claimSurface(0, false);
        if (profile.prefix.length && (!isolation || isolation === 'led')) send(sysexPackets([...profile.prefix, 14, 0, 247]));
        else if (model === 1) send([11, 176, 0, 0]);
    }
    model = 0; configured = false;
    initialization = []; ledAt = ledReadyAt = -Infinity;
    return inputReady;
}

function configure(next: LaunchpadModel): boolean {
    if (typeof host_ext_midi_remap_set !== 'function' || typeof host_ext_midi_remap_enable !== 'function' ||
        typeof host_external_surface !== 'function' || typeof move_midi_external_send !== 'function') return false;
    // 254 is the host's BLOCK sentinel: UI receives the original note, firmware gets no note-on.
    const routing = !isolation || isolation === 'route';
    if (routing && !claimChannel(0, 0, 254)) return false;
    if (routing && (!host_ext_midi_remap_enable(true) || !claimSurface(0, true))) {
        claimChannel(0, 0, -1); claimSurface(0, false); return false;
    }
    model = next; profile = LAUNCHPAD_PROFILES[next]; configured = true; ledCache.fill(-1); scan = 0;
    initialization = next === 1 ? [[11, 176, 0, 0], [11, 176, 0, 1]] : [
        sysexPackets([...profile.prefix, 14, 1, 247]), // Programmer mode
    ];
    if (profile.configurePressure) initialization.push(sysexPackets([...profile.prefix, 11, 0, 1, 247]));
    if (isolation && isolation !== 'led') initialization = [];
    return true;
}

/** Build the selected keyboard locally. A first press never needs knob metadata. */
function ensureLayout(now?: number): void {
    const selected = appState.activeTrack.index;
    const route = portFor(selected).track.kind + ':' + selected;
    const signature = [route, keyboardState.mode, keyboardState.layout, keyboardState.scale, baseNoteFor(selected)].join(':');
    if (signature !== layoutSignature) {
        // A frozen display can retain instance-wide approach capability while
        // the normal key/scale mapping changes during recorded modulation.
        const retainView = previewFrozen && route === destination;
        if (!retainView) { controlLights = null; approachEnabled = false; }
        destination = route;
        layoutSignature = signature; track = selected; sampledAt = -Infinity;
        const notes = buildPadMap(keyboardState.mode, keyboardState.layout, keyboardState.scale, baseNoteFor(track), 8,
            surfaceFirstRow(keyboardState.layout));
        const cells = buildSurfaceCells(notes, keyboardState.layout, isPianoLayout(keyboardState.mode, keyboardState.layout));
        for (let bank = 0; bank < 2; bank++) {
            banks[bank].cells = cells.slice(bank * 32, bank * 32 + 32);
            if (!retainView) banks[bank].view = null;
            banks[bank].payload = '';
        }
        ledCache.fill(-1); frameReady = retainView && frameReady; pendingViews.fill(null); sampleBank = 0;
        recoverAt = (now ?? Date.now()) + 1000;
    }
}

function sample(now: number): void {
    if (!configured || !sessionReady() || !engineReady()) return;
    ensureLayout(now);
    if (previewFrozen || now - sampledAt < 50) return;
    if (sampleBank === 0 || !controlLights) {
        const page = schwungPageFor(track, 'midi_fx1');
        controlLights = page.ready && page.moduleId === 'harmonybus' ? surfaceControlLights(page) : [];
    }
    readPreviewBank(now);
}

function readPreviewBank(now: number): void {
    sampledAt = now;
    const port = portFor(track);
    if (!visited.has(destination)) {
        if (port.setParam('midi_fx1:surface_enabled', '1') === false) return;
        visited.set(destination, port);
    }
    // One native preview per poll: each bank updates at 10 Hz, with no
    // two-bank burst on the audio thread. MIDI input is never throttled.
    {
        const bank=sampleBank;sampleBank=1-sampleBank;
        const state = banks[bank];
        const payload = previewPayload(state.cells, keyboardState.layout === 2 || keyboardState.layout === 3);
        if (payload !== state.payload) {
            if (port.setParam('midi_fx1:surface_preview' + bank, payload) === false) return;
            state.payload = payload;
        }
        const readStarted = Date.now();
        const sharedView = isolation ? null : matchingMovePreview(track, payload, now);
        const view = sharedView ??
            parseHarmonySnapshot(port.getParam('midi_fx1:surface_view' + bank));
        if (isolation && !sharedView) {
            isolationMetrics.reads++;
            isolationMetrics.waitMs = Math.max(isolationMetrics.waitMs, Date.now() - readStarted);
        }
        // A busy shared parameter slot is not evidence that geometry was
        // lost. Retain the last complete snapshot and retry at normal rate.
        if(!view&&now>=recoverAt){
            // A restored/replaced HB instance may have lost runtime geometry.
            // Re-establish it with a bounded one-second recovery backoff.
            banks.forEach(entry=>{entry.payload='';});visited.delete(destination);recoverAt=now+1000;
        }
        if (view) {
            // Permission belongs to the instrument, even while the other half
            // of the display still shows the previous frame.
            approachEnabled = view.pianoApproach === true;
            pendingViews[bank] = view;
            if (pendingViews[0] && pendingViews[1]) {
                // Both halves must describe the same harmony/key context.
                // A transition between polls waits for the other half.
                const signatureFor = (snapshot: HarmonySnapshot): string => JSON.stringify([
                    snapshot.current, snapshot.effective, snapshot.lookahead, snapshot.scale, snapshot.footer,
                    snapshot.input, snapshot.ready, snapshot.effectiveColor, snapshot.playColor, snapshot.bothColor, snapshot.tonicColor,
                    snapshot.settings, snapshot.globalScale, snapshot.tonic, snapshot.fullLookahead, snapshot.pianoApproach]);
                if (signatureFor(pendingViews[0]) === signatureFor(pendingViews[1])) {
                    banks[0].view = pendingViews[0]; banks[1].view = pendingViews[1];
                    pendingViews.fill(null); frameReady = true;
                }
            }
            recoverAt=now+1000;
            const scale = view.globalScale ?? view.input;
            const resolved = scale ? FOLLOWER_KEYBOARD_SCALES[scale.resolved - 1] : undefined;
            if (resolved !== undefined && (keyboardState.scale !== resolved || (view.input && keyboardState.rootPc !== view.input.root))) {
                keyboardState.scale = resolved;
                if (view.input) keyboardState.rootPc = view.input.root;
                markUiStateDirty(); appState.dirty = true;
                layoutSignature = ''; sampledAt = -Infinity;
            }
        }
    }
}

function colors(): number[] {
    return banks.flatMap((bank, bankIndex) => {
        if (!bank.view) return new Array(32).fill(0);
        const preview = { notes: Int16Array.from(bank.cells, cell => cell.pitch),
            targets: bank.cells.map(cell => cell.target), rows: bank.cells.map(cell => cell.row) };
        return withSurfacePreview(track, bank.view, preview, () => bank.cells.map((cell, index) => {
            const physical = bankIndex * 32 + index;
            const down = held.get(physical)?.track === track;
            const approach = cell.target >= 0;
            let color = approach ? harmonyApproachColor(index, track, down) : cell.pitch >= 0 ?
                harmonyPlaybackColor(harmonyPadColor(cell.pitch, track) ?? 0, track, index, down) : 0;
            if (model === 1) return legacyColor(color, approach, cell.pitch >= 0 && [2, 3].includes(keyboardState.layout),
                down, harmonyPadPlaying(track, index));
            return color;
        }));
    });
}

/** New gestures and the LEDs underneath them must use the same layout. */
function padSurface(): 'cloud' | 'field' | 'grid' | 'keyboard' {
    if (cloudSurfaceActive()) return 'cloud';
    if (fieldActive()) return 'field';
    return gridActive() ? 'grid' : 'keyboard';
}

function requestedModel(): LaunchpadModel | 0 {
    if (globalThis.overtakeParked === true || isolation === 'off') return 0;
    return isolation ? 2 : flagValue('hblaunchpad') as LaunchpadModel | 0;
}

/** Process source changes before draining queued notes, even with Launchpad off. */
function drainSurfaceInput(): boolean {
    const next = requestedModel();
    if (next === model) return flushLaunchpadInput();
    // A busy note retry must not postpone cancellation or replay old onsets.
    // Unload already attempts the shared drain: do not spend a second wait here.
    const drained = unloadLaunchpad();
    if (next) configure(next);
    return drained;
}

/** Give pending MIDI priority. An idle queue leaves this tick's one drain for
 * remote Harp actions collected later in the frame. */
export function tickLaunchpadInput(): boolean | undefined {
    return surfaceInput.hasPending() ? drainSurfaceInput() : undefined;
}

/** One RGB SysEx per visual frame; legacy hardware retains its message limit.
 * Failed queue writes keep the entire frame pending for a bounded retry. */
export function tickLaunchpad(now = Date.now(), inputReady?: boolean): void {
    // Standalone callers and ticks with no early work drain here. Never retry
    // a refused batch twice or give a second batch its own wait this tick.
    if (!(inputReady ?? drainSurfaceInput())) return;
    // Defer feedback if the remote poll just queued a release or settings
    // changed between the input and feedback phases.
    if (!configured || surfaceInput.hasPending() || requestedModel() !== model || isolation === 'route') return;
    if (initialization.length) {
        if (send(initialization[0])) initialization.shift();
        return;
    }
    if (isolation === 'led') {
        // Fixed four-Hz frame: no harmony reads, colors, layout, or live inputs.
        if (now - ledAt >= 250) {
            ledAt = now;
            const level = Math.floor(now / 250) % 2 ? 16 : 32;
            send(sysexPackets([...profile.prefix, 3, ...Array.from({ length: 64 }, (_, index) =>
                [3, launchpadNote(2, index), level, level, level]).flat(), 247]));
        }
        return;
    }
    const surface = padSurface();
    if (surface === 'keyboard') sample(now);
    else frameReady = true;
    if (isolation === 'preview') return;
    if (previewFrozen) return;
    // Original Launchpad accepts at most 400 MIDI messages/sec; leave headroom.
    if (now < ledReadyAt || now - ledAt < (model === 1 ? 6 : 25)) return;
    // Bound attempts too: a full USB queue must not cause a retry storm.
    ledAt = now;
    if (!frameReady) return;
    // Pulses stay at their on endpoint: no repeated animation traffic on USB.
    const desired = surface === 'cloud' ? cloudColors(8) :
        surface === 'field' ? fieldColors('launchpad', 8, 8) :
        surface === 'grid' ? gridColors('launchpad', 8, 8) :
        withSteadyHarmonyLights(() => withHarmonyPadFrame(colors));
    const track = appState.activeTrack.index;
    const motifKeys = motifEditorFor(track) ? schwungPageFor(track, 'midi_fx1').ctl?.page?.keys : null;
    for (let slot = 0; slot < 8; slot++) {
        const light = controlLights?.[slot] ?? { base: 0, color: 0, animation: 0 };
        const phraseControl = slot === 0 && recentPhraseControlActive() || motifKeys?.[slot] === 'motif_recent';
        const color = slot === 6 && fieldXYAvailable() ? (fieldXYActive() ? 119 : 32) :
            phraseControl ? 123 : light.animation ? light.color : light.base;
        desired.push(model === 1 ? legacyColor(color, false, false, false, false) : color);
    }
    desired.push(modifier ? (model === 1 ? 63 : 120) : (model === 1 ? 12 : 0));
    if (model !== 1) {
        // One read-only descriptor snapshot per LED frame. No native polls.
        const actions = modeActionDescriptors();
        for (const [slot, cc] of sideToMoveCc.entries()) {
            const action = actions.find(item => item.cc === cc);
            const state = modeButtonColor(cc, WHITE_DIM);
            const erasing = cc === 119 && (fieldEraseActive() || gridEraseActive());
            desired.push(state === 0 || (action && !action.available) ? 0 : erasing ? C_REC_RED :
                sideHeld.has(slot) ? C_WHITE : action?.active ? C_GREEN : state === WHITE_BRIGHT ? C_WHITE : C_LIGHTGREY);
        }
    }
    const changed: number[] = desired[72] !== ledCache[72] ? [72] : [];
    const ledCount = desired.length;
    for (let checked = 0; checked < ledCount && changed.length < (model === 1 ? 2 : ledCount); checked++) {
        const index = scan++ % ledCount;
        if (desired[index] !== ledCache[index] && !changed.includes(index)) changed.push(index);
    }
    if (!changed.length) return;
    const address = (index: number): number => index < 64 ? launchpadNote(model as LaunchpadModel, index) :
        index < 72 ? profile.topCc + index - 64 : index === 72 ? profile.modifier : rightCc(index - 73);
    const packets = model === 1 ? changed.flatMap(index => [index >= 64 && index < 72 ? 11 : 9,
        index >= 64 && index < 72 ? 176 : 144, address(index), desired[index]]) :
        sysexPackets([...profile.prefix, 3, ...changed.flatMap(index => [3, address(index),
            ...(desired[index] >= 0x200000 ? [(desired[index] >> 14) & 127, (desired[index] >> 7) & 127, desired[index] & 127] :
                PAD_PALETTE[desired[index]].map(component => Math.round(component * 127 / 255)))]), 247]);
    if (send(packets)) {
        changed.forEach(index => { ledCache[index] = desired[index]; });
        // Existing host defaults drain three USB MIDI packets per 128-sample
        // callback. Keep only the latest desired frame while this one drains.
        ledReadyAt = profile.prefix.length ? now + Math.ceil((packets.length / 4) * 128000 / (44100 * 3)) : now;
    }
}

function finishPlayingPad(index: number, note: number, owner: Owner): void {
    if (!owner.directPort) queueInput(128, note, 0, owner);
    release(index);
    if (owner.directPort && engineReady()) seqCmdFlush();
}

/** Releases retain the press owner across track, page and performance-mode changes. */
export function onMidiMessageExternal(data: number[]): void {
    if (isolation) return; // Isolate generated workload from physical external input.
    if (!launchpadAvailable() || data.length < 3 || !data.every(value => Number.isInteger(value))) return;
    const [status, note, value] = data;
    if (status < 128 || status > 239 || (status & 15) !== 0 || note < 0 || note > 127 || value < 0 || value > 127) return;
    const type = status & 240, index = launchpadIndex(model as LaunchpadModel, note);
    const top = type === 176 ? note - profile.topCc : -1;
    const isModifier = note === profile.modifier && (model === 1 ? type === 144 || type === 128 : type === 176);
    if (isModifier) { modifier = type !== 128 && value > 0; return; }
    // On X and Mini MK3 the seven buttons below the modifier are contextual.
    if (model !== 1 && type === 176 && note >= 19 && note <= 79 && note % 10 === 9) {
        const slot = (note - 19) / 10;
        if (value > 0) {
            if (sideHeld.has(slot)) return;
            sideHeld.add(slot);
        } else if (!sideHeld.delete(slot)) return;
        routeModeAction(sideToMoveCc[slot], value);
        sampledAt = -Infinity;
        return;
    }
    if (top >= 0 && top < 8) {
        // A top button can span a page or mode change. Its original press
        // consumes both duplicate CCs and its matching release.
        if (controls.has(top)) {
            if (!value) {
                const finish = controls.get(top);
                controls.delete(top);
                if (finish) { flushLaunchpadInput(); finish(); }
                sampledAt = -Infinity;
            }
            return;
        }
        if (!value || !sessionReady() || !engineReady()) return;
        if (gridActive()) {
            controls.set(top, null);
            if (top < 4) gridNavigate('launchpad', top === 2 ? -1 : top === 3 ? 1 : 0, top === 0 ? 1 : top === 1 ? -1 : 0, 8, 8);
            else gridSurfaceControl('launchpad', top);
            return;
        }
        if (modifier && top === 6 && fieldXYAvailable()) {
            controls.set(top, null); toggleFieldXY(); return;
        }
        if (modifier && top === 7 && fieldActive()) {
            controls.set(top, null); clearFieldOutput(); return;
        }
        const ready = flushLaunchpadInput();
        if (top === 0 && !modifier && recentPhraseControlActive()) {
            controls.set(top, null);
            if (ready) addRecentPhraseNotes();
            else seqToast('Input busy, tap again');
            return;
        }
        const page = schwungPageFor(appState.activeTrack.index, 'midi_fx1');
        if (!page.ready || page.moduleId !== 'harmonybus') return;
        if (!modifier && motifEditorFor(appState.activeTrack.index) && page.ctl?.page?.keys?.[top] === 'motif_recent') {
            controls.set(top, null);
            if (ready) motifAction(page, 'motif_recent');
            else seqToast('Input busy, tap again');
            return;
        }
        if (modifier) { toggleSurfaceLatch(page, top); controls.set(top, null); }
        else controls.set(top, beginSurfaceControl(page, top));
        sampledAt = -Infinity; return;
    }
    if (index < 0 || (type !== 128 && type !== 144 && type !== 160)) return;
    const down = type === 144 && value > 0;
    const previous = held.get(index);
    // A live note outranks the current pad layout until its finger lifts.
    // Zero pressure is a valid pressure report, not a release.
    if (previous && !down) {
        if (type !== 160) finishPlayingPad(index, note, previous);
        else if (!previous.directPort) queueInput(160, note, value, previous);
        else {
            previous.directPort.sendMidi(160, previous.pitch, value);
            seqCmd(`npr ${previous.track} ${previous.pitch} ${value}`); seqCmdFlush();
        }
        return;
    }
    // Clips can suspend Grid without disabling it. Retire pending edits
    // before the same physical buttons go back to being keyboard notes.
    if (gridEnabled() && !gridActive()) releaseGridSource('launchpad');
    const surface = padSurface();
    if (surface !== 'keyboard') {
        // A repeated onset after a missed up must not leave a sounding
        // note underneath a new Grid edit or Cloud/Field gesture.
        if (previous) finishPlayingPad(index, note, previous);
        if (surface === 'cloud') {
            if (type === 160) cloudPadPressure('launchpad', index, value);
            else cloudPad('launchpad', index, down, 8, value);
        } else if (surface === 'field') {
            if (type === 160) fieldPressure('launchpad', index, value);
            else fieldPad('launchpad', index, down, 8, 8, modifier || fieldEraseActive());
        } else {
            if (type === 160) gridPressure('launchpad', index, value);
            else gridPad('launchpad', index, down, value, 8, 8, modifier);
        }
        return;
    }
    if (!down || !sessionReady() || !engineReady()) return;
    ensureLayout();
    const bank = banks[index >> 5], cell = bank.cells[index % 32];
    if (!cell) return;
    if (cell.pitch < 0) {
        if (cell.target < 0) return;
        // A cold approach key needs native permission before it can be recorded.
        // Let either bank answer, including when a normal pad was pressed first.
        if (!previewFrozen && sampledAt === -Infinity && !bank.view) readPreviewBank(Date.now());
        if (!approachEnabled) return;
    }
    const directPort = chainInstance(track) >= 0 && typeof host_module_set_param_blocking === 'function' ? null : portFor(track);
    // Native repeats close the old address in the processor. A switch to
    // direct MIDI bypasses it, so queue the old native note-off explicitly.
    if (previous && !previous.directPort && directPort) finishPlayingPad(index, note, previous);
    else release(index);
    const pitch = cell.target >= 0 ? pianoApproachIdentity(cell.target, cell.row) : cell.pitch;
    const velocity = seqState.fullVelocity ? 127 : value;
    const alias = directPort && hasDirectAlias(directPort, pitch);
    const owner = { track, pitch, directPort };
    held.set(index, owner);
    if (!directPort) queueInput(144, note, velocity, owner, cell.target >= 0 ? cell.target - pitch : 0,
        cell.target >= 0 ? cell.row ? cell.row - 1 : 3 : -1);
    else if (!alias) {
        if (cell.target >= 0) directPort.setParam('midi_fx1:hb_movy_input_approach', `${pitch},${cell.target - pitch},${cell.row ? cell.row - 1 : 3}`);
        directPort.sendMidi(144, pitch, velocity);
        seqCmd(`non ${track} ${pitch} ${velocity}`); seqCmdFlush();
    }
}

declare function host_ext_midi_remap_set(input: number, output: number): boolean;
declare function host_ext_midi_remap_enable(enabled: boolean): boolean;
declare function host_external_surface(enabled: number): boolean;
declare function move_midi_external_send(packets: number[]): boolean;

declare function host_module_set_param_blocking(key: string, value: string, timeout: number): boolean;
