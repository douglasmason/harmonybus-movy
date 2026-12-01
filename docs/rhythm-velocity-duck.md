# Velocity ducking from a rhythm clip

A kick can give the Comp or Bass part room on the beat. Each accepted kick immediately reduces the velocity of a new follower attack. Later attacks recover linearly over the selected musical interval. The actor keeps its pitches, timing, note lengths and instrument. Both strings of a Travis Pick pinch receive the same percentage reduction, so the difference between their accents survives.

## Try it with Travis Pick

1. Load **Travis Pick 2b** on the Comp actor. Put a kick on beat one in another track's clip, add a snare on the following eighth, and launch both clips.
2. Open **Joint Play → Comp Source Expression**. Choose the drum track with **K4 Rhythm Source**, its clip with **K5 Rhythm Clip**, and **Kick 36** with **K6 Rhythm Lane**. Choose the actual note if the kit uses another assignment.
3. Set **K7 Duck Depth %** to **60** and **K8 Duck Release** to **1/4**. Leave **Source Weaving** off for the guitar's own rhythm. On the kick, an authored velocity of 100 becomes 40. Half a beat later it becomes 70. At the next beat it is back to 100. The snare leaves that recovery alone.
4. Turn K7 to zero to compare. For a pumping effect, use a kick on each beat and a half-note release. Every accepted kick restarts the reduction.

The three source selectors are shared with the actor's **Sources** page. With Source Weaving on, that same selection can also supply the actor's rhythm according to Follow Amount. Duck Depth controls velocity independently. **All** listens to any accepted onset in the chosen donor clip. **Own** or a clip on the actor's own track gives no cross-track trigger.

## Playback and storage

Release choices run from a sixteenth note to a bar and follow transport tempo. Recorded Euclidean and other saved generator clips can donate accepted hits. If the donor is stopped, muted or playing another slot, new notes sound at their normal velocity. Sequenced attacks on the destination are eligible. Held notes, live pad input, literal rendered-note playback and free generator audition retain their existing expression. At 100% depth a sounding attack bottoms out at MIDI velocity 1, preserving its note-off. The donor's velocity and gate length do not set the depth or release.

The route saves the source, depth and release with the Set and participates in Undo. Starting transport, reloading a Set or relaunching the donor starts a fresh envelope. **Clips → Fill → Recorded XY** requires ducking to be off for its exact-gate Bake. An external donor's accepted hits are absent from that XY recording.

Open-Field's Sidechain pack uses a tape track or beat to drive an audio gain envelope. Movy uses accepted MIDI attacks as the trigger and samples the envelope only for new notes. [Open-Field Sidechain](https://github.com/LaP0573/open-field-packs/tree/a23a35c6d3bbc70170ae099fdc12208c2e35d02f/sidechain)
