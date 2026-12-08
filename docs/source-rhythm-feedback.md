# Read a rhythm source and its follower

In **Joint Play**, open the receiving actor’s **Source Preview**. An actor with an external rhythm clip and either Source Weaving or Duck Depth enabled displays the current transport bar in two rows. The 16 cells run left to right in groups of four. The underline follows the transport.

| Row | What you see |
| --- | --- |
| **Source** | A solid cell marks a selected donor hit that passed the route’s lane and follow decision, or restarted the actor’s duck envelope. |
| **Actor** | A solid cell marks a sequencer note-on. A hollow cell means ducking lowered the MIDI velocity of at least one note in that cell. A dot means no observed attack. |

![Comp Source Preview showing a kick in cell one and guitar attacks in cells one, three, five, seven and nine. The first two guitar attacks are hollow.](source-rhythm-feedback.png)

This frame comes from the stock Travis Pick part and a kick/snare clip playing through the native engine. The selected kick on track 5 softened the pinch and the following eighth. The underline has reached beat three.

**Try it with a kick and Travis Pick.** Load **Travis Pick 2b** on Comp. On **Comp Source Expression**, use K4–K6 to select the drum track, clip and **Kick 36**. Set **Duck Depth** to 60% and **Duck Release** to 1/4. Leave **Source Weaving** off and launch both clips. Open **Comp Source Preview**. With a kick on beat one and a snare on the following eighth, beat one lights in both rows. The guitar’s following eighth has a hollow Actor cell and an empty Source cell. At the next quarter note the guitar is back at full velocity. A kick during a guitar rest lights only the Source row. [Velocity controls](rhythm-velocity-duck.md) · [Travis Pick](travis-pick.md)

With Source Weaving enabled, a lower Follow Amount can admit an actor’s own attack while skipping an external one. A selected external hit can also arrive while pitch or expression material is unavailable. The separate rows let you see each outcome. A velocity already at MIDI 1 stays solid when it cannot be reduced further.

The display groups chords, rapid repeats and microtiming into sixteenth-note cells. It reports Movy sequencer attacks before HarmonyBus voicing, MIDI routing and audio. The marks stay visible until the bar turns over. Stopping transport, loading a Set or changing the actor’s route clears the observation. It adds no clip or recording data.

The Move OLED and browser Joint Play mirror use the same drawing code. Touch a knob to see its normal parameter readout. The existing step buttons remain available for playing motifs and operations.
