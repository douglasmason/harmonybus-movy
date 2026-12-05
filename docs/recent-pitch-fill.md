# Play an improvised phrase through Event Heads

Movy hbclean.372 adds **Recent** to the pitch selector in **Clips → Fill**. Play a chord and two answering notes on a melodic follower track. Event Heads can read those three attacks forward and backward, even if the track has no saved clip. The result is an editable clip that follows the conductor.

1. Play and release a short phrase on a mapped follower track. Keep the same track and transport state while opening **Clips Setup → K5 Fill**.
2. Choose that track with **K1**. Turn **K2** one click left from **C1** to **Recent**.
3. Turn **K6** to **Event heads**. **K3** sets the time between attacks. **K4** selects a single forward head or adds reverse, ping-pong or a second forward head. For example, play **C+E**, then **G**, then **A**. With **1/4** and **+ Reverse** at the default offsets, the first beat combines **C+E+A**. On the second beat both heads reach **G**, which sounds once.
4. Choose a follower destination with **Travel Map** set to **Relative** or **Closest Split**. Set the length with **K5**, select **Own content** with **K7**, and tap an empty pad on that row. Launch the clip and change the conductor chord. Tapping an occupied pad replaces its clip. One Undo restores it.

| Fill choice on K6 | What happens to the recent pitches |
| --- | --- |
| **Sequence** | Each rhythm attack advances one note or simultaneous chord group. K3/K4 choose a rhythm track and clip, including a drum clip or its recent taps. |
| **Fit pitch** | Position within the destination determines which pitch group plays on each rhythm attack. |
| **Original** | The phrase keeps its own timing, velocities and gates. Its first note starts on beat one if transport was stopped. While playing, the phrase keeps the first attack's position within the bar. |
| **Event heads** | One or two heads select whole pitch groups at the chosen spacing. Each voice keeps its accent and its gate is limited to the space before the next attack. |

Recent stores the played input pitch, the key and scale known at each attack, and any per-note operation recorded in Capture. Finger release order leaves the original chord order intact. A recorded conductor chord selection belongs on a conductor destination. Literal rendered MIDI can still be recovered with ordinary Capture. Recorded XY Bake uses a saved actor clip containing its XY recording.

Preview and Fill leave the take available for another variation, a motif, or ordinary Capture. If you play more notes after previewing, touch a Fill knob to refresh it before writing. Capture's existing track, transport and new-take boundaries still apply. [Recent rhythm](recent-rhythm-fill.md) · [Clip Fill and Undo](clip-fill.md)
