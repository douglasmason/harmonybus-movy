/** Independent task expectations. Keep wording free of the destination label. */
export const tasks = [
    // Intent, mode, stable group, page level, parameter, physical knob
    ['Choose which track supplies the harmony.', 'Chord Play', 'Setup', 'cp_setup', 'cp_conductor', 1],
    ['Add small timing variations to the notes you play.', 'Normal Play', 'Mapping', 'follower_play_tools', 'humanize_timing', 1],
    ['Change how the melody part is recorded.', 'Joint Play', 'Recording', 'joint_record', 'joint_record_melody', 4],
    ['Switch the lettering to full-height capitals.', 'HB Settings', 'Core', 'root', 'ui_primary_font', 5],
    ['Choose the tonic for the conductor’s live key.', 'Chord Play', 'Conductor Settings', 'cp_Conductor_explicit_key', 'cp_track_0_key_center_tonic', 2],
    ['Write the selected motif into a clip.', 'Motif Play', 'Rhythm & Motifs', 'motif_load', 'motif_load_write', 8],
    ['Choose the track supplying instrument automation for the melody.', 'Joint Play', 'Melody', 'joint_source_automation_3', 'joint_source_3_instrument_track', 1],
    ['Adjust the chance that an operation fires.', 'Grid Sequencer', 'Operation Settings', 'motion_timing', 'motion_probability', 5],
    ['Change how the follower chooses its root note.', 'Normal Play', 'Harmony & Timing', 'follower_root', 'follower_root_policy', 1],
    ['Change the speed of the melody arpeggio.', 'Chord Play', 'Melody Sound', 'cp_Melody_arp_player', 'arp_rate', 4],
    ['Spread the sample points farther apart.', 'Field Play', 'Core', 'field_spread', 'field_spread', 2],
    ['Choose what drives the bass instrument’s playback position.', 'Joint Play', 'Bass', 'joint_source_position_1', 'joint_source_1_instrument_driver', 1],
    ['Set the first sequence position input.', 'Normal Play', 'Mapping', 'sequence_inputs', 'sequence_input_1', 1],
    ['Save a report of how you use the controls.', 'HB Settings', 'Usage', 'interface_usage', 'usage_export', 2],
    ['Change the tonic of the live key.', 'Normal Play', 'Harmony & Scales', 'explicit_key', 'key_center_tonic', 1],
    ['Change the energy of a song section.', 'Joint Play', 'Song Sections', 'joint_section_shape', 'joint_section_energy', 2],
    ['Change the octave of the notes the follower plays.', 'Normal Play', 'Mapping', 'follower_play', 'play_octave', 4],
    ['Choose how to voice the backing chords.', 'Chord Play', 'Sound', 'cp_Sound_output', 'cp_track_2_chord_voicing', 6],
    ['Check which chord the conductor expects next.', 'Joint Play', 'Harmony & Timing', 'joint_overview', 'joint_overview_next', 3],
];

const normalize = value => value.trim().replace(/\s+/g, ' ').toLowerCase();

export function review(snapshot, expectations = tasks) {
    const issues = [], checks = [];
    const stats = {panels: 0, groups: 0, grouped: 0, headers: 0};
    for (const {mode, sections} of snapshot.modes) {
        const names = new Set(), words = new Map();
        for (const {id, label, pages} of sections) {
            const flag = (kind, detail, positions = [], face = null, error = false, related = []) =>
                issues.push({mode, group: id, label, kind, detail, positions, face, error, related});
            stats.panels += pages.length;
            if (id !== 'Core') {
                stats.groups++;
                stats.grouped += pages.length;
                const name = normalize(label);
                if (!name || names.has(name)) flag('Duplicate group', label, [], null, true);
                names.add(name);
                // A whole generic label repeated in a longer sibling is worth a human test.
                for (const [other, sibling] of words) {
                    if (name.split(' ').includes(other) || other.split(' ').includes(name))
                        flag('Overlapping names', sibling.label + ' / ' + label, [], null, false, [sibling.id]);
                }
                words.set(name, {id, label});
                const occupied = pages[0].controls.filter(Boolean).length;
                if (occupied <= 2) flag('Sparse opening', occupied + ' of 8 knob positions used', [0]);
                if (pages.length > 8) flag('Long group', pages.length + ' panels');
            }
            stats.headers += pages.filter(page => page.faces.Block.shown !== null).length;
            for (const face of ['Mixed', 'Block']) {
                const titles = new Map();
                for (const [index, page] of pages.entries()) {
                    const shown = page.faces[face].shown;
                    if (shown === null) continue; // Field terrain has a fixed header.
                    const key = normalize(shown);
                    if (!key) flag('Blank title', page.title, [index], face, true);
                    if (shown.endsWith('..')) flag('Shortened title', shown, [index], face);
                    if (!titles.has(key)) titles.set(key, []);
                    titles.get(key).push(index);
                }
                for (const positions of titles.values()) {
                    if (positions.length > 1)
                        flag('Identical titles', pages[positions[0]].faces[face].shown, positions, face, true);
                }
            }
        }
    }
    for (const [prompt, mode, group, level, key, knob] of expectations) {
        const sections = snapshot.modes.find(entry => entry.mode === mode)?.sections ?? [];
        const row = sections.findIndex(section => section.id === group);
        const section = sections[row];
        const page = section?.pages.findIndex(panel => panel.level === level && panel.controls[knob - 1]?.key === key) ?? -1;
        if (page < 0) {
            issues.push({kind: 'Missing route', mode, group, label: section?.label ?? group,
                detail: [prompt, level, key, 'K' + knob].join(' / '), positions: [], error: true});
            continue;
        }
        // Forward jog from the first playing panel. Mode choice, Grid overview,
        // final knob gesture and the return trip are outside this measurement.
        const turns = (row ? sections[0].pages.length + row - 1 : 0) + page;
        checks.push({prompt, mode, group, label: section.label, page, knob, key, turns, clicks: row ? 1 : 0});
    }
    return {stats, issues, checks};
}
