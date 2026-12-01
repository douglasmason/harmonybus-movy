# Turn the last phrase into a playable motif

Movy 0.34.1-hbclean.366 pairs with HarmonyBus 0.2.329. Install HarmonyBus first. This package also includes [adding a recent phrase to Scale Finder](scale-finding.md).

1. Play on a melodic track and release the notes. Record can stay off. The transport can be running or stopped.
2. On that same track, go directly to **Motif Play**, choose an operation lane assigned to **Play Motif**, and open **Edit Motif → Motif Tools**.
3. Touch **Last phrase** (K7). The browser studio's corresponding knob and the seventh top button on a configured Launchpad work on that same Tools page.
4. The last attack is the initial anchor. To move it, select another note step and use **Anchor** in Motif Edit. The first note played in that attack group is the reference pitch. Use the existing step editor to add relative operations.
5. Press **Record / Done** to save in a free user slot and assign it to the lane. **Cancel** discards the draft. Changing tracks with an uncommitted retrospective draft also discards it. The source phrase remains available for ordinary Capture until one of its normal clearing actions, such as a transport edge or track change.

For example, play C and E together, leave a rest, and land on G. The draft shows a two-note step, a rest, and a one-note step. With G as the anchor, triggering on A moves the opening dyad to D and F♯. Choose the opening step as the anchor to hear the same shape relative to C instead.

## What is recovered

Movy reads the shared 512-edge Capture history once, on request. Running takes use elapsed transport ticks. Stopped takes use elapsed audio frames at the current session tempo. The reader rounds boundaries to the motif editor's 1/24-beat grid. It preserves onset order, per-voice velocity and pitch, grouping attacks that fall on the same grid point.

A motif step has one duration for all its voices. It uses the group's latest release, capped at the next attack. A gap becomes a rest. Crossing legato gates and individual release times within a chord remain available in ordinary Capture. Drums, unreleased notes, same-pitch retriggers inside one grid point, chords over eight voices, and phrases over 32 steps including rests get feedback. Shorter phrases can be imported without changing settings.

The draft uses raw input pitches for follower entries and rendered pitches for entries that Capture already stored as rendered. Both become chromatic intervals with chord generation off. The draft can be reharmonized by authoring relative operations. Capture retains its original metadata, timing and per-note gates. The feature adds no periodic scan or extra note-arrival processing.
