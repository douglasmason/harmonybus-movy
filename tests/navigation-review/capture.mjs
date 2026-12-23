/** Walk the compiled Move dispatcher. The only direct jump sets the starting position. */
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';

export async function capture(root) {
    const load = file => import(pathToFileURL(resolve(root, file)));
    const built = name => load('dist/esm/' + name + '.js');
    // The existing Session fixture installs the host metadata and verifies the
    // ordinary jog edges, modifier, Grid overview, and font control before us.
    await load('browser-test/hb-session-modifier.mjs');
    const {PNG} = createRequire(resolve(root, 'package.json'))('pngjs');
    const {groupLabel, jumpLevels, panelSpec, panelHeading, PANEL_LAYOUT_VERSION} = await built('renderer/panel-catalog');
    const {renderBrowseView} = await built('renderer/browse-view');
    const {appState, VIEW_BROWSE} = await built('app/state');
    const {changeFont} = await built('app/interface-usage');
    const {headerText, drawHeader} = await built('renderer/header');
    const {fontWidth, fontPrint} = await built('font/index');
    const {primaryLabel, selectPrimaryFont} = await load('src/font/primary.mjs');
    const {schwungPageFor} = await built('renderer/schwung-grid');
    const {sessionPlayMode, inputModeSelectorChoice, inputModeSelectorOpen} = await built('seq/router-buttons');
    const grid = await built('seq/grid');
    const field = await built('seq/field-play');
    const track = () => schwungPageFor(appState.activeTrack.index, 'midi_fx1');
    const modes = [
        ['Normal Play', track], ['Motif Play', track],
        ['Joint Play', (await built('seq/joint-panels')).jointPage],
        ['Grid Sequencer', grid.gridPage], ['Field Play', field.fieldPage],
        ['Chord Play', (await built('seq/chord-play')).chordPage],
        ['HB Settings', (await built('seq/hb-settings')).settingsPage],
    ];

    let clock = Date.now();
    const now = Date.now;
    Date.now = () => clock;
    const send = (key, value) => globalThis.onMidiMessageInternal([176, key, value]);
    const press = key => { send(key, 127); send(key, 0); };
    const turn = (steps = 1) => {
        for (let step = 0; step < Math.abs(steps); step++) send(14, steps < 0 ? 127 : 1);
    };
    const previous = {fill_rect: globalThis.fill_rect, clear_screen: globalThis.clear_screen};
    const pixels = Buffer.alloc(128 * 64);
    globalThis.clear_screen = () => pixels.fill(0);
    globalThis.fill_rect = (x, y, width, height, color) => {
        const start = Math.max(0, Math.trunc(x));
        const end = Math.min(128, Math.trunc(x) + Math.trunc(width));
        if (end <= start) return;
        for (let row = Math.max(0, Math.trunc(y)); row < Math.min(64, Math.trunc(y) + Math.trunc(height)); row++)
            pixels.fill(color ? 255 : 0, row * 128 + start, row * 128 + end);
    };

    function readPage(surface, mode, group, position, size) {
        const ctl = surface.ctl;
        const spec = panelSpec(mode, ctl.page);
        const path = [mode, group, position + 1].join(' / ');
        assert.ok(spec.known, path + ' uncatalogued ' + ctl.page.level);
        assert.equal(spec.group, group, path);
        assert.ok(!ctl.hbNavigation.isMenu() && appState.currentView !== VIEW_BROWSE, path);
        const controls = Array.from({length: 8}, (_, slot) => {
            const key = surface.keyAt(slot);
            if (!key || key.startsWith('cp_blank_')) return null;
            return {key, name: surface.labelAt(slot) || key};
        });
        // Older builds used the full shared title. Keep historical comparisons possible.
        const title = panelHeading ? panelHeading(mode, ctl.page, ctl.pageLabel())
            : ctl.page.level === 'root' ? mode : ctl.pageLabel();
        const faces = {};
        for (const face of ['Mixed', 'Block']) {
            // The bundled app and the unbundled text helper have distinct module state.
            changeFont(face);
            selectPrimaryFont(face);
            clear_screen();
            if (mode === 'Field Play') field.renderField();
            else surface.render(mode);
            const frame = Buffer.from(pixels);
            const count = (position + 1) + '/' + size;
            let shown = null;
            if (ctl.hbNavigation.active()) {
                const label = primaryLabel(groupLabel(group, mode));
                const full = primaryLabel(mode) + ' > ' + label;
                clear_screen();
                drawHeader(primaryLabel(title), count);
                fontPrint(1, 58, fontWidth(full) <= 126 ? full : label, 1);
                assert.ok(frame.subarray(0, 128 * 7).equals(pixels.subarray(0, 128 * 7)), path + ' ' + face + ' header');
                assert.ok(frame.subarray(128 * 57).equals(pixels.subarray(128 * 57)), path + ' ' + face + ' footer');
                [shown] = headerText(primaryLabel(title), count);
            }
            const png = PNG.sync.write({width: 128, height: 64, data: frame}, {colorType: 0, inputColorType: 0});
            faces[face] = {shown, image: png.toString('base64')};
        }
        changeFont('Mixed');
        return {level: ctl.page.level, title, controls, faces};
    }

    function walk([mode, getSurface], index) {
        const id = index + 1;
        clock += 800;
        press(50);
        assert.ok(inputModeSelectorOpen(), mode + ' Session');
        turn(id - inputModeSelectorChoice());
        press(MoveMainButton);
        assert.equal(sessionPlayMode(), id, mode);
        if (mode === 'Grid Sequencer' && grid.gridOverview()) turn();
        const surface = getSurface();
        surface.goToPage(0);
        const nav = surface.ctl.hbNavigation;
        const {groups, indices: core} = nav.state();
        assert.equal(nav.state().mode, mode);
        assert.equal(groups.length === 0, mode === 'Field Play', mode);
        const seen = new Set();
        const collect = (group, indices, row = -1) => {
            assert.ok(indices.length, mode + ' empty ' + group);
            return indices.map((expected, position) => {
                if (row >= 0) {
                    // Start each round trip from the same last playing panel.
                    turn(1 + row);
                    const path = mode + ' / ' + group + ' / ' + (position + 1);
                    assert.ok(nav.isMenu() && nav.state().choice === row, path + ' not highlighted');
                    if (!position) checkMenu(surface, groups, row, mode);
                    press(MoveMainButton);
                    assert.equal(nav.state().category, group, path + ' entry');
                    turn(position);
                } else if (position) turn();
                assert.equal(surface.pageIndex, expected, mode + ' ' + group);
                assert.ok(!seen.has(expected), mode + ' repeated index ' + expected);
                seen.add(expected);
                const page = readPage(surface, mode, group, position, indices.length);
                if (row >= 0) {
                    const path = mode + ' / ' + group + ' / ' + (position + 1);
                    press(51);
                    assert.ok(nav.isMenu() && nav.state().choice === row, path + ' first Back lost row');
                    press(51);
                    assert.equal(sessionPlayMode(), id, path + ' second Back left mode');
                    assert.ok(!nav.isMenu() && nav.state().category === 'Core' && surface.pageIndex === core.at(-1),
                        path + ' second Back lost playing panel');
                }
                return page;
            });
        };
        const sections = [{id: 'Core', label: 'Core', pages: collect('Core', core)}];
        for (const [row, group] of groups.entries()) {
            const label = groupLabel(group, mode);
            const indices = surface.ctl.pages.map((page, index) => ({index, ...panelSpec(mode, page)}))
                .filter(spec => spec.group === group).sort((left, right) => left.order - right.order)
                .map(spec => spec.index);
            sections.push({id: group, label, pages: collect(group, indices, row)});
        }
        assert.equal(seen.size, surface.pageCount, mode + ' unreachable pages');
        return {mode, sections};
    }

    function checkMenu(surface, groups, row, mode) {
        const group = groups[row];
        const jumps = jumpLevels?.(mode, group);
        for (const face of ['Mixed', 'Block']) {
            changeFont(face);
            selectPrimaryFont(face);
            const label = primaryLabel(groupLabel(groups[row], mode));
            assert.ok(fontWidth('* ' + label) <= 126, mode + ' / ' + label + ' overflows in ' + face);
            surface.render(mode);
            const frame = Buffer.from(pixels);
            const hint = primaryLabel(jumps ? 'Click:enter Shift+click:jump' : 'Left:back Click:enter');
            assert.ok(fontWidth(hint) <= 126, mode + ' / ' + label + ' footer overflows in ' + face);
            renderBrowseView(groups.map(group => ({name: '  ' + primaryLabel(groupLabel(group, mode))})),
                row, primaryLabel(mode + ' > Settings'), hint);
            assert.ok(frame.equals(pixels), mode + ' / ' + label + ' menu mismatch in ' + face);
            if (jumps) {
                send(MoveShift, 127);
                press(MoveMainButton);
                send(MoveShift, 0);
                turn(jumps.length - 1);
                surface.render(mode);
                const jumpFrame = Buffer.from(pixels);
                const rows = jumps.map(level => {
                    const page = surface.ctl.pages.find(page => page.level === level);
                    const name = primaryLabel(panelHeading(mode, page, page.name));
                    assert.ok(fontWidth(name) <= 126, name + ' overflows in ' + face);
                    return {name};
                });
                assert.ok(rows.length <= 6, 'All jump rows fit on one Move display');
                renderBrowseView(rows, rows.length - 1, label + primaryLabel(' > Jump to'), primaryLabel('Back:cancel Click:go'));
                assert.ok(jumpFrame.equals(pixels), mode + ' / ' + label + ' shortcuts mismatch in ' + face);
                press(51);
            }
        }
        changeFont('Mixed');
    }

    try {
        return {layout: PANEL_LAYOUT_VERSION, modes: modes.map(walk)};
    } finally {
        Object.assign(globalThis, previous);
        Date.now = now;
        changeFont('Mixed');
        selectPrimaryFont('Mixed');
    }
}
