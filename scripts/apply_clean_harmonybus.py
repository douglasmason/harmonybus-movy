#!/usr/bin/env python3
"""Apply the minimal HarmonyBus-Movy integration to pinned upstream Movy.

The integration covers:
1. Fresh Sets seed all 16 Movy chains with HarmonyBus + a simple synth, locally muted.
2. Schwung PAGE mode owns hosted module parameter rendering.
3. While Schwung owns a page, knob touch/release never enters Movy's enum overlay path.
4. Upstream transport LINK defaults on for new/legacy Sets; saved explicit values still win.
5. Runtime clip metadata gives HarmonyBus actual conductor cycle lengths and phases.

Pad routing and saved chain persistence retain upstream behavior. Capture preserves HarmonyBus rendered-note identity, matching Record.
An explicit clip edit adds Quantize + Fill Gaps using shared playback timing.
"""
from __future__ import annotations

from patch_deleted_set import patch_deleted_set
from patch_follower_snapshot import patch_follower_snapshot
from patch_diagnostic_refresh import patch_diagnostic_refresh
from patch_page_latency import patch_page_latency
from patch_tap_hold import patch_tap_hold
from patch_touch_release import patch_touch_release
from patch_running_transport import patch_running_transport
from patch_movy_record_bridge import patch_record_bridge
import argparse
import subprocess
import json
import base64
from patch_loop_bridge import patch_loop_bridge
from patch_actor_source import patch_actor_source
from patch_visual_beat import patch_visual_beat
from patch_pressure_recording import patch_pressure_recording
from patch_arp_pressure import patch_arp_pressure
from patch_performance_touch import patch_performance_touch
from patch_motion_controls import patch_motion_controls
from patch_native_track_colors import patch_native_track_colors
from patch_performance_steps import patch_performance_steps
from patch_motifs import patch_motifs
from patch_render_rhythm import patch_render_rhythm
from patch_performance_mode import patch_performance_mode
from patch_clip_performance import patch_clip_performance
from patch_follower_input import patch_follower_input
from patch_harmony_pads import patch_harmony_pads
from patch_responsive_persistence import patch_responsive_persistence
from patch_recorded_operations import patch_recorded_operations
from patch_render_velocity import patch_render_velocity
from patch_durable_data import patch_durable_data
from patch_stock_field import patch_stock_field
from patch_field_lfo import patch_field_lfo
from pathlib import Path


def replace_once(source: str, before: str, after: str, label: str) -> str:
    """Replace one exact upstream seam, accepting an already-applied result."""
    if after in source:
        return source
    count: int = source.count(before)
    if count != 1:
        raise RuntimeError(f"{label}: expected one seam, found {count}")
    return source.replace(before, after, 1)


def patch_fresh_set(path: Path) -> None:
    source: str = path.read_text()

    marker: str = "/* Defaults match init(): C tonic, Major, Chromatic/4ths, C3 on every track. */"
    helper: str = r'''/* HarmonyBus clean-build defaults. These are used ONLY for a Set with no
 * Movy UI blob. Once saved, ordinary upstream chain persistence owns the state. */
const HB_FRESH_CONDUCTOR = 'hb16,0,0,0,25,2,0,0,0,0,0,0,2,-1,0,0,0,0,1,0,-3,60,0,0,1,0;cp1,1,2,0,0,0,0,5,2,1,0;ds1,6;cq1,0,3;ph1,2;np1,0;pd1,6,3,3,2,0;pf1,17;pb1,2;pc2,2;pp1,3;ct1,1;ft1,1,2,3,4,13,14,15,16;ft2,1,2,3,4,13,14,15,16,5;rp2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,0,0,3,0,2,0,0,0,6,0,6,17,0,8,0,0,3,0,2,0,0,0,6,0,6;named1';
const HB_FRESH_FOLLOWERS = [
    'hb16,1,0,0,25,2,0,0,0,0,0,0,1,-1,0,0,0,0,1,0,-3,60,1,0,1,0;cp1,0,17,8,0,0,0,5,2,1,0;ds1,6;cq1,0,3;ph1,2;np1,0;pd1,6,3,3,2,0;pf1,17;pb1,2;pc2,2;pp1,3;ct1,1;ft1,1,2,3,4,13,14,15,16;ft2,1,2,3,4,13,14,15,16,5;rp2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,0,0,3,0,2,0,0,0,6,0,6,17,0,8,0,0,3,0,2,0,0,0,6,0,6;named1',
    'hb16,1,0,0,25,2,0,0,0,0,0,0,2,-1,0,0,0,0,1,0,-3,60,1,0,1,0;cp1,0,17,8,0,0,0,5,2,1,0;ds1,6;cq1,0,3;ph1,2;np1,0;pd1,6,3,3,2,0;pf1,17;pb1,2;pc2,2;pp1,3;ct1,1;ft1,1,2,3,4,13,14,15,16;ft2,1,2,3,4,13,14,15,16,5;rp2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,0,0,3,0,2,0,0,0,6,0,6,17,0,8,0,0,3,0,2,0,0,0,6,0,6;named1',
    'hb16,1,0,0,25,2,0,0,0,0,0,0,3,-1,0,0,0,0,1,0,-3,60,1,0,1,0;cp1,0,17,8,0,0,0,5,2,1,0;ds1,6;cq1,0,3;ph1,2;np1,0;pd1,6,3,3,2,0;pf1,17;pb1,2;pc2,2;pp1,3;ct1,1;ft1,1,2,3,4,13,14,15,16;ft2,1,2,3,4,13,14,15,16,5;rp2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,0,0,3,0,2,0,0,0,6,0,6,17,0,8,0,0,3,0,2,0,0,0,6,0,6;named1',
];

const HB_FRESH_RECEIVERS = [
    'hb16,3,0,0,25,2,0,0,0,0,0,0,2,-1,0,0,0,0,1,0,-3,60,0,0,1,0;cp1,0,17,8,0,0,0,5,2,1,0;ds1,6;cq1,0,3;ph1,2;np1,0;pd1,6,3,3,2,0;pf1,17;pb1,2;pc2,2;pp1,3;ct1,1;ft1,1,2,3,4,13,14,15,16;ft2,1,2,3,4,13,14,15,16,5;rp2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,0,0,3,0,2,0,0,0,6,0,6,17,0,8,0,0,3,0,2,0,0,0,6,0,6;named1',
    'hb16,3,0,0,25,2,0,0,0,0,0,0,1,-1,0,0,0,0,1,0,-3,60,0,0,1,0;cp1,0,17,8,0,0,0,5,2,1,0;ds1,6;cq1,0,3;ph1,2;np1,0;pd1,6,3,3,2,0;pf1,17;pb1,2;pc2,2;pp1,3;ct1,1;ft1,1,2,3,4,13,14,15,16;ft2,1,2,3,4,13,14,15,16,5;rp2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,0,0,3,0,2,0,0,0,6,0,6,17,0,8,0,0,3,0,2,0,0,0,6,0,6;named1',
    'hb16,3,0,0,25,2,0,0,0,0,0,0,2,-1,0,0,0,0,1,0,-3,60,0,0,1,0;cp1,0,17,8,0,0,0,5,2,1,0;ds1,6;cq1,0,3;ph1,2;np1,0;pd1,6,3,3,2,0;pf1,17;pb1,2;pc2,2;pp1,3;ct1,1;ft1,1,2,3,4,13,14,15,16;ft2,1,2,3,4,13,14,15,16,5;rp2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,0,0,3,0,2,0,0,0,6,0,6,17,0,8,0,0,3,0,2,0,0,0,6,0,6;named1',
    'hb16,3,0,0,25,2,0,0,0,0,0,0,3,-1,0,0,0,0,1,0,-3,60,0,0,1,0;cp1,0,17,8,0,0,0,5,2,1,0;ds1,6;cq1,0,3;ph1,2;np1,0;pd1,6,3,3,2,0;pf1,17;pb1,2;pc2,2;pp1,3;ct1,1;ft1,1,2,3,4,13,14,15,16;ft2,1,2,3,4,13,14,15,16,5;rp2,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,0,0,3,0,2,0,0,0,6,0,6,17,0,8,0,0,3,0,2,0,0,0,6,0,6;named1',
];

function freshHarmonyBusChains() {
    return Array.from({ length: TRACK_COUNT }, (_, t) => {
        const pos = t % 4;
        return {
            t,
            comp: [
                { c: 'midi_fx1', m: 'harmonybus',
                  s: t === 0 ? HB_FRESH_CONDUCTOR + ';freshrole1' : t >= 12 ? HB_FRESH_RECEIVERS[pos] : pos === 0 ? HB_FRESH_CONDUCTOR : HB_FRESH_FOLLOWERS[pos - 1] },
                ...(t < 12 ? [{ c: 'synth', m: 'plaits' }] : []),
            ],
            /* gain,pan,muted,send1,send2. Local audio is muted; MIDI is not. */
            mix: '1.0000,0.0000,1,0.0000,0.0000',
        };
    });
}

'''
    if helper not in source:
        source = replace_once(source, marker, helper + marker, "fresh-set helper insertion")

    before: str = (
        "    /* A Set with no UI blob at all is new work: it takes the shipped default,\n"
        "     * which puts tracks 1-4 on movy's own chains. */\n"
        "    loadSetHostChoice(null);\n"
        "    /* A Set with no UI blob wants no movy chains — the same clean slate schwung\n"
        "     * gives an unseen set when it seeds empty slots. */\n"
        "    restoreChains(null, null);\n"
    )
    after: str = (
        "    /* A brand-new Set uses the dedicated HarmonyBus source template.\n"
        "     * loadSetHostChoice(null) retains upstream's normal NEW-SET host decision,\n"
        "     * so Movy 1-4 are Movy chains without inventing another host-mode path. */\n"
        "    loadSetHostChoice(null);\n"
        "    const hbFreshCount = restoreChains(freshHarmonyBusChains(), null);\n"
        "    if (hbFreshCount > 0) mlog('hb-clean: seeded ' + hbFreshCount + ' chain component(s)');\n"
    )
    source = replace_once(source, before, after, "fresh-set chain seed")
    path.write_text(source)


def patch_schwung_page_ownership(grid_path: Path, router_path: Path) -> None:
    grid: str = grid_path.read_text()
    grid = replace_once(
        grid,
        "let override: SchwungGridMode | null = null;",
        "/* Dedicated HarmonyBus build: hosted module params use Schwung's own PAGE UI. */\nlet override: SchwungGridMode | null = 'page';",
        "force Schwung PAGE mode",
    )
    grid_path.write_text(grid)

    router: str = router_path.read_text()

    before_touch: str = '''            knobModel()?.handleKnobTouch(d1);
            {   /* Schwung shows the held param's full name and value in the
                 * header strip, and a dive is a click WITH a knob held — both
                 * need the same finger movy just saw. */
                const m2 = knobModel();
                const sp2 = m2 ? schwungActiveFor(appState.activeTrack.index,
                                m2.getComponentKey ? m2.getComponentKey() : 'synth') : null;
                if (sp2) sp2.knobTouch(d1, true);
            }
'''
    after_touch: str = '''            {   /* A Schwung page owns the gesture exclusively. Sending the same
                 * touch into Movy's model opens its unrelated/stale enum overlay. */
                const m2 = knobModel();
                const sp2 = m2 ? schwungActiveFor(appState.activeTrack.index,
                                m2.getComponentKey ? m2.getComponentKey() : 'synth') : null;
                if (sp2) { sp2.knobTouch(d1, true); appState.dirty = true; }
                else m2?.handleKnobTouch(d1);
            }
'''
    router = replace_once(router, before_touch, after_touch, "Schwung-exclusive knob touch")

    before_release: str = '''            if (knobModel()?.handleKnobRelease(d1)) seqToast('Wrong preset type');
            {
                const m2 = knobModel();
                const sp2 = m2 ? schwungActiveFor(appState.activeTrack.index,
                                m2.getComponentKey ? m2.getComponentKey() : 'synth') : null;
                if (sp2) sp2.knobTouch(d1, false);
            }
'''
    after_release: str = '''            {
                const m2 = knobModel();
                const sp2 = m2 ? schwungActiveFor(appState.activeTrack.index,
                                m2.getComponentKey ? m2.getComponentKey() : 'synth') : null;
                if (sp2) { sp2.knobTouch(d1, false); appState.dirty = true; }
                else if (m2?.handleKnobRelease(d1)) seqToast('Wrong preset type');
            }
'''
    router = replace_once(router, before_release, after_release, "Schwung-exclusive knob release")

    # A click while a Schwung param is touched may return an editor intent. In
    # this dedicated PAGE build we keep Schwung's own display/peek and never
    # launch Movy's separate enum/list editor over it.
    before_editor: str = '''                if (intent && intent.action === 'open' && !openSchwungEditor(intent, spc)) {
                    mlog('schwung-open unhandled ' + (intent.key || '?')
                       + ' kind=' + (intent.meta ? intent.meta.kind : '?'));
                }
'''
    after_editor: str = '''                if (intent && intent.action === 'open') {
                    mlog('hb-clean: Schwung owns editor intent ' + (intent.key || '?'));
                }
'''
    router = replace_once(router, before_editor, after_editor, "disable Movy Schwung editor open")
    router_path.write_text(router)


def patch_transport(engine_path: Path, persist_path: Path) -> None:
    engine: str = engine_path.read_text()
    engine = replace_once(
        engine,
        "            link_enabled: false,\n",
        "            link_enabled: true,\n",
        "transport link engine default",
    )
    engine_path.write_text(engine)

    persist: str = persist_path.read_text()
    persist = replace_once(
        persist,
        "    // Link defaults off; a legacy save without a `link` line loads with it off.\n    engine.link_enabled = false;\n",
        "    // HarmonyBus clean build defaults native Move transport follow on.\n    // A saved explicit `link` line is parsed below and still overrides this.\n    engine.link_enabled = true;\n",
        "transport link load default",
    )
    persist_path.write_text(persist)


def patch_upstream_expectations(root: Path) -> None:
    """Adapt upstream tests whose assumptions are intentionally changed here."""
    chain_test_path: Path = root / "browser-test/logic/tracks-chain.mjs"
    chain_test: str = chain_test_path.read_text()
    chain_test = replace_once(
        chain_test,
        "    eq('resetUiState unloads the previous set\\'s modules',\n"
        "       writes.filter((w) => w[0] === 'chains' && w[1] === '0\\n').length, 1);",
        "    const { decodeBulk } = await import('../../dist/esm/track/bulk.js');\n"
        "    const fresh = decodeBulk(writes.find((w) => w[0] === 'chains')?.[1]);\n"
        "    eq('fresh Set replaces the previous chains with 16 HB and synth pairs',\n"
        "       fresh?.length, (12 * 2 + 4) * 3);\n"
        "    for (let track = 0; track < 16; track++) {\n"
        "      const offset = track < 12 ? track * 6 : 72 + (track - 12) * 3;\n"
        "      eq('fresh HB slot ' + track, fresh?.[offset + 1], 'midi_fx1');\n"
        "      eq('fresh HB module ' + track, fresh?.[offset + 2], 'harmonybus');\n"
        "      if (track < 12) eq('fresh synth module ' + track, fresh?.[offset + 5], 'plaits');\n"
        "    }\n"
        "    const { pendingPayloadFor } = await import('../../dist/esm/track/chain-payload.js');\n"
        "    const { serializeUiState, applyUiState } =\n"
        "      await import('../../dist/esm/seq/ui-state.js');\n"
        "    for (let track = 0; track < 16; track++) {\n"
        "      const saved = pendingPayloadFor(track);\n"
        "      const role = track >= 12 ? 3 : track % 4 === 0 ? 0 : 1;\n"
        "      const destination = track % 4 === 0 ? 2 : track % 4;\n"
        "      const values = saved?.comp[0]?.s?.split(';')[0].split(',');\n"
        "      eq('fresh HB state format ' + track, values?.[0], 'hb16');\n"
        "      eq('fresh HB state field count ' + track, values?.length, 26);\n"
        "      eq('fresh HB role ' + track, Number(values?.[1]), role);\n"
        "      eq('fresh HB render channel ' + track, Number(values?.[12]), destination);\n"
        "      eq('fresh HB source channel ' + track, Number(values?.[13]), -1);\n"
        "      eq('fresh local audio mute ' + track, saved?.mix?.split(',')[2], '1');\n"
        "    }\n"
        "    const savedSet = JSON.parse(serializeUiState());\n"
        "    eq('fresh Set saves all 16 source chains', savedSet.chains.length, 16);\n"
        "    savedSet.chains[0].comp[0].s = savedSet.chains[0].comp[0].s.replace(\n"
        "      /^hb16,0,/, 'hb16,1,');\n"
        "    const customState = savedSet.chains[0].comp[0].s.split(';');\n"
        "    const customHeader = customState[0].split(','); customHeader[12] = '9';\n"
        "    customState[0] = customHeader.join(','); savedSet.chains[0].comp[0].s = customState.join(';');\n"
        "    applyUiState(JSON.stringify(savedSet));\n"
        "    eq('custom render channel survives reload', Number(pendingPayloadFor(0)?.comp[0]?.s?.split(',')[12]), 9);\n"
        "    eq('saved HB role survives reload',\n"
        "      Number(pendingPayloadFor(0)?.comp[0]?.s?.split(',')[1]), 1);",
        "fresh-set chain test",
    )
    chain_test_path.write_text(chain_test)

    persist_test_path: Path = root / "engine/crates/seq-core/src/persist.rs"
    persist_test: str = persist_test_path.read_text()
    persist_test = replace_once(
        persist_test,
        "fn link_enabled_round_trips_and_defaults_off()",
        "fn link_enabled_round_trips_and_defaults_on()",
        "transport persistence test name",
    )
    persist_test = replace_once(
        persist_test,
        "// A legacy save without a `link` line loads with the link off.",
        "// A legacy save without a `link` line follows native Move by default.",
        "transport persistence test comment",
    )
    persist_test = replace_once(
        persist_test,
        "assert!(!e3.link_enabled, \"legacy save → link off\");",
        "assert!(e3.link_enabled, \"legacy save → link on\");",
        "transport persistence test assertion",
    )
    persist_test = replace_once(
        persist_test,
        "        e3.link_enabled = true; // pre-set to prove load() clears it",
        "        e3.link_enabled = false; // prove a legacy load enables the default",
        "legacy transport test initial state",
    )
    persist_test = replace_once(
        persist_test,
        "        assert!(e3.link_enabled, \"legacy save → link on\");",
        "        assert!(e3.link_enabled, \"legacy save → link on\");\n"
        "        e.link_enabled = false;\n"
        "        assert!(load(&mut e2, &serialize(&e)));\n"
        "        assert!(!e2.link_enabled, \"saved explicit link off survives reload\");",
        "saved transport opt-out persists",
    )
    persist_test_path.write_text(persist_test)

    engine_test_path: Path = root / "engine/crates/seq-core/src/engine.rs"
    engine_test: str = engine_test_path.read_text()
    before_off: str = "        let mut e = engine();"
    for name in ("link_off_movy_play_starts_without_inject",
                 "link_off_move_fa_does_not_start_movy",
                 "link_off_move_fc_keeps_movy_playing",
                 "an_external_clock_fits_the_take_to_the_existing_tempo"):
        marker: str = f"fn {name}() {{"
        start: int = engine_test.index(marker)
        stop: int = engine_test.index("\n    }", start)
        test_body: str = engine_test[start:stop]
        if "e.link_enabled = false;" not in test_body:
            test_body = replace_once(
                test_body, before_off,
                before_off + "\n        e.link_enabled = false;",
                f"explicit unlinked setup for {name}",
            )
            engine_test = engine_test[:start] + test_body + engine_test[stop:]
    for name in ("move_play_starts_movy_when_stopped", "move_stop_stops_movy"):
        marker = f"fn {name}() {{"
        start = engine_test.index(marker)
        stop = engine_test.index("\n    }", start)
        test_body = replace_once(
            engine_test[start:stop],
            "        e.link_enabled = true;",
            "        assert!(e.link_enabled, \"fresh engine follows native transport by default\");",
            f"default transport behavior in {name}",
        )
        engine_test = engine_test[:start] + test_body + engine_test[stop:]
    engine_test_path.write_text(engine_test)

    for test_file in ("abi-parity.mjs", "track-colors.mjs"):
        test_path: Path = root / "browser-test" / test_file
        test_source: str = test_path.read_text()
        fixture_names: tuple[str, ...] = (
            ("host/plugin_api_v1.h", "host/shadow_constants.h")
            if test_file == "abi-parity.mjs" else ("shared/constants.mjs",)
        )
        for fixture_name in fixture_names:
            test_source = replace_once(
                test_source,
                f"'/Users/dake/git/cld/schwung/src/{fixture_name}'",
                f"(process.env.SCHWUNG_ROOT || '/Users/dake/git/cld/schwung') + '/src/{fixture_name}'",
                f"portable Schwung fixture {fixture_name}",
            )
        test_path.write_text(test_source)


def patch_touch_buttons(root: Path) -> None:
    """Activate hosted HB actions once per capacitive touch gesture."""
    page_path: Path = root / "src/renderer/schwung-page.ts"
    source: str = page_path.read_text()
    source = replace_once(source,
        "    const qualify = (k: string) =>",
        "    const touchActions = new Map<number, string>();\n    const qualify = (k: string) =>",
        "touch action ownership")
    source = replace_once(source,
        "        knobTurn: (slot: number, delta: number) => {\n            const dir",
        "        knobTurn: (slot: number, delta: number) => {\n            if (touchActions.has(slot)) return;\n            const dir",
        "touch action turn deduplication")
    before: str = "        knobTouch: (slot: number, down: boolean) => { ctl.onKnobTouch(slot, down); },"
    after: str = """        knobTouch: (slot: number, down: boolean) => {
            ctl.onKnobTouch(slot, down);
            if (!down) {
                const heldKey = touchActions.get(slot);
                touchActions.delete(slot);
                if (heldKey === 'mod_chrom_below' || heldKey === 'mod_scale_above')
                    ctl.commitEnum(heldKey, 0);
                return;
            }
            if (touchActions.has(slot)) return;
            if (port.getParam(moduleReadKey(componentKey)) !== 'harmonybus') return;
            const key = ctl.keyAt(slot);
            const meta = ctl.metaAt(slot);
            if (!key || !meta || meta.readOnly) return;
            if (meta.writeOnly) {
                touchActions.set(slot, key);
                ctl.onClick(slot);
            } else if (key === 'mod_chrom_below' || key === 'mod_scale_above') {
                touchActions.set(slot, key);
                ctl.commitEnum(key, 1);
            }
        },"""
    page_path.write_text(replace_once(source, before, after, "touch button activation"))


def patch_panel_titles(root: Path) -> None:
    """Carry Schwung's current page label through Movy's header model."""
    map_path_to_replacements: dict[str, list[tuple[str, str]]] = {
        "src/renderer/schwung-page.ts": [
            ("import { mlog } from '../log.js';", "import { mlog } from '../log.js';\nimport { drawHeader } from './header.js';"),
            ("            ctl.render(ctx, { title, bands: BANDS });",
             "            ctl.render(ctx, { title, bands: BANDS });\n"
             "            // Schwung already resolves the touched parameter and current value.\n"
             "            // Restore its touch feedback in the header owned by Movy.\n"
             "            const touchHeader = ctl.describePage({ title }).header;\n"
             "            if (touchHeader.inverted) drawHeader(touchHeader.left, touchHeader.right, true);"),
            ("    readonly pageIndex: number;", "    readonly pageIndex: number;\n    readonly pageTitle: string;"),
            ("        get pageIndex() { return ctl.pageIndex; },",
             "        get pageIndex() { return ctl.pageIndex; },\n"
             "        get pageTitle() { return ctl.pageLabel(); },"),
        ],
        "src/app/tick.ts": [
            ("{ index: number; count: number } | undefined", "{ index: number; count: number; title: string } | undefined"),
            ("{ index: sp.pageIndex, count: sp.pageCount }", "{ index: sp.pageIndex, count: sp.pageCount, title: sp.pageTitle }"),
        ],
        "src/renderer/knob-view.ts": [
            ("export interface BankOverride { index: number; count: number }",
             "export interface BankOverride { index: number; count: number; title?: string }"),
            ("const rightText = vm.drumPadName || vm.bankName;",
             "const rightText = vm.drumPadName || bank?.title || vm.bankName;"),
        ],
    }
    for relative_path, replacements in map_path_to_replacements.items():
        path: Path = root / relative_path
        source: str = path.read_text()
        for before, after in replacements:
            source = replace_once(source, before, after, f"page title in {relative_path}")
        path.write_text(source)


def patch_playhead_poll(path: Path) -> None:
    source = path.read_text()
    source = replace_once(source, "let pollCountdown = 1;", "let pollCountdown = 1;\nlet lastStatusPollAt = 0;", "poll deadline clock")
    source = replace_once(source, "    if (--pollCountdown <= 0) {\n        pollCountdown = STATUS_POLL_TICKS;",
        "    const pollNow = Date.now();\n    if (--pollCountdown <= 0 || (pollNow - lastStatusPollAt >= 40 || pollNow < lastStatusPollAt)) {\n        lastStatusPollAt = pollNow;\n        pollCountdown = STATUS_POLL_TICKS;", "playhead deadline")
    path.write_text(source)


def main() -> int:
    parser: argparse.ArgumentParser = argparse.ArgumentParser()
    parser.add_argument("movy_root", type=Path)
    args: argparse.Namespace = parser.parse_args()
    root: Path = args.movy_root.resolve()

    patch_panel_titles(root)
    patch_touch_buttons(root)
    patch_fresh_set(root / "src/seq/ui-state.ts")
    patch_schwung_page_ownership(
        root / "src/renderer/schwung-grid.ts",
        root / "src/midi/router.ts",
    )
    patch_transport(
        root / "engine/crates/seq-core/src/engine.rs",
        root / "engine/crates/seq-core/src/persist.rs",
    )
    patch_upstream_expectations(root)
    patch_loop_bridge(root)
    patch_record_bridge(root)
    patch_playhead_poll(root / "src/seq/engine.ts")
    patch_visual_beat(root)
    patch_responsive_persistence(root)
    patch_arp_pressure(root)
    poll_test = root / "browser-test/logic/seq-engine.mjs"
    poll_source = poll_test.read_text()
    poll_anchor = "    eq('bpm mirrored', seqState.bpmX100, 13350);"
    poll_extra = """
    // Heavy UI ticks must not stretch an eight-tick poll to hundreds of ms.
    const originalNow = Date.now;
    let clock = originalNow() + 100;
    Date.now = () => clock;
    try {
        seqEngineTick();
        const { statusSeq } = await import('../../dist/esm/seq/engine.js');
        const polls = statusSeq();
        for (let frame = 1; frame <= 4; frame++) {
            clock += 20; engine.status.tick = 5000 + frame; seqEngineTick();
        }
        eq('slow UI polls every 40 ms during playback', statusSeq() - polls, 2);
        eq('step clock catches up on the fourth slow frame', seqState.engineTick, 5004);
    } finally { Date.now = originalNow; }
"""
    poll_test.write_text(replace_once(poll_source,poll_anchor,poll_anchor+poll_extra,"slow UI poll regression"))

    integration_root: Path = Path(__file__).resolve().parents[1] / 'integration'
    record_patch: Path = integration_root / 'recorded-chords.patch'
    record_applied: subprocess.CompletedProcess[bytes] = subprocess.run(
        ['git', 'apply', '--reverse', '--check', str(record_patch)], cwd=root, capture_output=True)
    patch: Path = integration_root / 'clip-tools.patch'
    applied: subprocess.CompletedProcess[bytes] = subprocess.run(
        ['git', 'apply', '--reverse', '--check', str(patch)], cwd=root, capture_output=True)
    if applied.returncode != 0 and record_applied.returncode != 0:
        subprocess.run(['git', 'apply', str(patch)], cwd=root, check=True)
    record_patch: Path = integration_root / 'recorded-chords.patch'
    record_applied: subprocess.CompletedProcess[bytes] = subprocess.run(
        ['git', 'apply', '--reverse', '--check', str(record_patch)], cwd=root, capture_output=True)
    if record_applied.returncode != 0:
        subprocess.run(['git', 'apply', str(record_patch)], cwd=root, check=True)
    (root / 'browser-test/hb-touch.mjs').write_text((integration_root / 'hb-touch.mjs').read_text())
    (root / 'browser-test/hb-analysis.mjs').write_text((integration_root / 'hb-analysis.mjs').read_text())
    (root / 'browser-test/hb-clip-tools.mjs').write_text((integration_root / 'hb-clip-tools.mjs').read_text())
    map_path_to_base64: dict[str, str] = json.loads((integration_root / 'clip-baselines.json').read_text())
    for relative_path, encoded_png in map_path_to_base64.items():
        (root / relative_path).write_bytes(base64.b64decode(encoded_png))
    patch_pressure_recording(root)
    patch_performance_touch(root)
    patch_motion_controls(root)
    patch_native_track_colors(root)
    patch_performance_steps(root)
    patch_performance_mode(root)
    patch_clip_performance(root)
    patch_follower_input(root)
    patch_harmony_pads(root)
    patch_running_transport(root)
    patch_deleted_set(root)
    patch_follower_snapshot(root)
    patch_diagnostic_refresh(root)
    patch_page_latency(root)
    patch_tap_hold(root)
    patch_touch_release(root)
    patch_recorded_operations(root)
    patch_render_velocity(root)
    patch_durable_data(root)
    from patch_controls import patch_controls
    patch_controls(root)
    from patch_step_move import patch_step_move
    patch_step_move(root)
    from patch_capture import patch_capture
    patch_capture(root)
    from patch_input_info import patch_input_info
    patch_input_info(root)
    from patch_humanize import patch_humanize
    patch_humanize(root)
    from patch_input_recording import patch_input_recording
    patch_input_recording(root)
    from patch_hb_tempo import patch_hb_tempo
    patch_hb_tempo(root)
    from patch_track_navigation import patch_track_navigation
    patch_track_navigation(root)
    (root / 'browser-test/hb-track-navigation.mjs').write_text((integration_root / 'hb-track-navigation.mjs').read_text())
    from patch_track_pulse import patch_track_pulse
    patch_track_pulse(root)
    from patch_pad_control_touch import patch_pad_control_touch
    patch_pad_control_touch(root)
    from patch_piano_approach import patch_piano_approach
    patch_piano_approach(root)
    from patch_follow_touch import patch_follow_touch
    patch_follow_touch(root)
    from patch_touch_labels import patch_touch_labels
    patch_touch_labels(root)
    from patch_touch_frame import patch_touch_frame
    patch_touch_frame(root)
    from patch_double_tap import patch_double_tap
    patch_double_tap(root)
    from patch_named_controls import patch_named_controls
    patch_named_controls(root)
    from patch_perf_measurement import patch_perf_measurement
    patch_perf_measurement(root)
    patch_motifs(root)
    patch_render_rhythm(root)
    from patch_step_modes import patch_step_modes
    patch_step_modes(root)
    from patch_operation_feedback import patch_operation_feedback
    patch_operation_feedback(root)
    from patch_live_displays import patch_live_displays
    patch_live_displays(root)
    from patch_motif_lanes import patch_motif_lanes
    patch_motif_lanes(root)
    from patch_track_pulse_startup import patch_track_pulse_startup
    patch_track_pulse_startup(root)
    from patch_chord_state import patch_chord_state
    patch_chord_state(root)
    from patch_light_priority import patch_light_priority
    patch_light_priority(root)
    from patch_knob_latch import patch_knob_latch
    patch_knob_latch(root)
    from patch_approach_mode import patch_approach_mode
    patch_approach_mode(root)
    from patch_triple_approach import patch_triple_approach
    patch_triple_approach(root)
    from patch_startup_host import patch_startup_host
    patch_startup_host(root)
    (root / "browser-test/hb-startup-host.mjs").write_text((integration_root / "hb-startup-host.mjs").read_text())
    from patch_shared_context import patch_shared_context
    patch_shared_context(root)
    from patch_panel_cleanup import patch_panel_cleanup
    patch_panel_cleanup(root)
    from patch_audio_profile import patch_audio_profile
    patch_audio_profile(root)
    from patch_request_profile import patch_request_profile
    patch_request_profile(root)
    from patch_mode_navigation import patch_mode_navigation
    patch_mode_navigation(root)
    from patch_pad_settings import patch_pad_settings
    patch_pad_settings(root)
    from patch_harmony_footer import patch_harmony_footer
    patch_harmony_footer(root)
    from patch_launchpad import patch_launchpad
    patch_launchpad(root)
    from patch_surface_input import patch_surface_input
    patch_surface_input(root)
    from patch_surface_frame import patch_surface_frame
    patch_surface_frame(root)
    from patch_travel_defaults import patch_travel_defaults
    patch_travel_defaults(root)
    from patch_motif_loader import patch_motif_loader
    patch_motif_loader(root)
    from patch_worker_profile import patch_worker_profile
    patch_worker_profile(root)
    from patch_thread_profile import patch_thread_profile
    patch_thread_profile(root)
    from patch_pressure_trace import patch_pressure_trace
    patch_pressure_trace(root)
    from patch_idle_probe import patch_idle_probe
    patch_idle_probe(root)
    from patch_output_capture import patch_output_capture
    patch_output_capture(root)
    from patch_joint_play import patch_joint_play
    patch_joint_play(root)
    from patch_session_modes import patch_session_modes
    patch_session_modes(root)
    from patch_grid import patch_grid
    patch_grid(root)
    from patch_shared_core import patch_shared_core
    patch_shared_core(root)
    from patch_clip_weave import patch_clip_weave
    patch_clip_weave(root)
    from patch_field_play import patch_field_play
    patch_field_play(root)
    patch_actor_source(root)
    from patch_source_routing import patch_source_routing
    patch_source_routing(root)
    from patch_variation import patch_variation
    patch_variation(root)
    patch_stock_field(root)
    patch_field_lfo(root)
    from patch_song_sections import patch_song_sections
    patch_song_sections(root)
    from patch_section_shaping import patch_section_shaping
    patch_section_shaping(root)
    from patch_section_participation import patch_section_participation
    patch_section_participation(root)
    from patch_drum_fill import patch_drum_fill
    patch_drum_fill(root)
    from patch_chord_play import patch_chord_play
    patch_chord_play(root)
    from patch_clips_view import patch_clips_view
    patch_clips_view(root)
    from patch_part_library import patch_part_library
    patch_part_library(root)
    from patch_drum_output import patch_drum_output
    patch_drum_output(root)
    from patch_clip_fill import patch_clip_fill
    patch_clip_fill(root)
    from patch_single_conductor import patch_single_conductor
    patch_single_conductor(root)
    # The UI must reload the engine when installing queued Chord Play.
    for relative_path in ('engine/crates/movy-dsp/src/lib.rs', 'src/seq/constants.ts'):
        version_path: Path = root / relative_path
        version_path.write_text(version_path.read_text().replace('0.74.0-single-conductor1', '0.75.0-chord-queue1'))
    from patch_joint_chords import patch_joint_chords
    patch_joint_chords(root)
    for relative_path in ('engine/crates/movy-dsp/src/lib.rs', 'src/seq/constants.ts'):
        version_path = root / relative_path
        version_path.write_text(version_path.read_text().replace('0.76.0-joint-chords1', '0.77.0-conductor-fill1'))
    from patch_device_startup import patch_device_startup
    patch_device_startup(root)
    from patch_drum_gesture import patch_drum_gesture
    patch_drum_gesture(root)
    from patch_performance_controls import patch_performance_controls
    patch_performance_controls(root)
    from patch_navigation_lights import patch_navigation_lights
    patch_navigation_lights(root)
    for relative_path in ('engine/crates/movy-dsp/src/lib.rs', 'src/seq/constants.ts'):
        version_path = root / relative_path
        version_path.write_text(version_path.read_text().replace('0.80.0-chord-queue2', '0.84.0-chord-range1'))
    from patch_interface_usage import patch_interface_usage
    patch_interface_usage(root)
    from patch_chord_labels import patch_chord_labels
    patch_chord_labels(root)
    from patch_settings_case import patch_settings_case
    patch_settings_case(root)
    from patch_ui_overhead import patch_ui_overhead
    patch_ui_overhead(root)
    from patch_audio_context import patch_audio_context
    patch_audio_context(root)
    # Keep the UI/native protocol in sync, including the concurrent context reader.
    for relative_path in ('engine/crates/movy-dsp/src/lib.rs', 'src/seq/constants.ts'):
        version_path: Path = root / relative_path
        version_text: str = version_path.read_text()
        previous_version: str
        for previous_version in ('0.84.0-chord-range1', '0.85.0-audio-context1'):
            version_text = version_text.replace(previous_version, '0.86.0-fill-library1')
        version_path.write_text(version_text)
    from patch_pad_position import patch_pad_position
    patch_pad_position(root)
    from patch_chord_discovery import patch_chord_discovery
    patch_chord_discovery(root)
    from patch_comp_generator import patch_comp_generator
    patch_comp_generator(root)
    from patch_ui_responsiveness import patch_ui_responsiveness
    patch_ui_responsiveness(root)
    from patch_parameter_ownership import patch_parameter_ownership
    patch_parameter_ownership(root)
    from patch_library_names import patch_library_names
    patch_library_names(root)
    from patch_chord_discovery import patch_discovery_context
    patch_discovery_context(root)
    from patch_operation_labels import patch_operation_labels
    patch_operation_labels(root)
    from patch_queue_feedback import patch_queue_feedback
    patch_queue_feedback(root)
    from patch_diagnostic_polling import patch_diagnostic_polling
    patch_diagnostic_polling(root)
    from patch_output_capture import patch_queue_report_access
    patch_queue_report_access(root)
    from patch_scale_finding import patch_scale_finding
    patch_scale_finding(root)
    from patch_mode_buttons import patch_mode_buttons
    patch_mode_buttons(root)
    from patch_session_loop import patch_session_loop
    patch_session_loop(root)
    from patch_external_mode_actions import patch_external_mode_actions
    patch_external_mode_actions(root)
    from patch_chord_queue_ownership import patch_chord_queue_ownership
    patch_chord_queue_ownership(root)
    from patch_native_scale_microphone import patch_native_scale_microphone
    patch_native_scale_microphone(root)
    from patch_param_replies import patch_param_replies
    patch_param_replies(root)
    from patch_queue_copy import patch_queue_copy
    patch_queue_copy(root)
    from patch_safe_state_reads import patch_safe_state_reads
    patch_safe_state_reads(root)
    from patch_queue_handoff import patch_queue_handoff
    patch_queue_handoff(root)
    for relative_path in ('engine/crates/movy-dsp/src/lib.rs', 'src/seq/constants.ts'):
        version_path = root / relative_path
        version_path.write_text(version_path.read_text().replace('0.103.0-queue-handoff1', '0.105.0-cloud4'))
    from patch_cloud_generator import patch_cloud_generator
    patch_cloud_generator(root)
    from patch_euclidean_surface import patch_euclidean_surface
    patch_euclidean_surface(root)
    from patch_grid import finalize_grid_expression
    finalize_grid_expression(root)
    from patch_automation_reader import patch_automation_reader
    patch_automation_reader(root)
    from patch_position_inputs import patch_position_inputs
    patch_position_inputs(root)
    from patch_source_routing import finish_source_feedback
    finish_source_feedback(root)
    for patch_name in ("upstream-0381.patch", "shared-live-gates.patch", "ui-overhead/priority-input.patch"):
        subprocess.run(["git", "apply", str(Path(__file__).resolve().parents[1] / "integration" / patch_name)], cwd=root, check=True)
    print("HarmonyBus clean integration applied")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
