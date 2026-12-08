# Audition a saved variation and answer on offbeats

Movy 0.34.1-hbclean.377 pairs with HarmonyBus 0.2.331.

## Try a different take without editing the source

1. Select an actor clip containing a recorded generator recipe, or start exploring a recipe from the user library. Turn **Variation Seed**. During playback the new seed takes effect at the next bar. Repeated turns update the same audition.
2. Use **Restore Saved Controls** to compare with the saved seed and control curves. Stop ends the audition. The source clip and library entry retain their original settings.
3. To keep the variation, select an empty destination clip and use ordinary **Record**. The destination receives the chosen seed, the recipe, its length, the actor settings and its supported automation. The seed locks during recording and count-in.

A recipe can fork when the library validator can represent it faithfully. It accepts whole bars, zero loop start and transpose, 1× speed, mapped actor settings and generator automation. If a clip contains edited notes or other automation, the controller reports the reason and leaves it intact. For Euclidean patterns, use Rotation. With a seed-insensitive pattern, two seeds can sound alike.

## Let one track answer another

In **Joint Play → actor → Sources**, choose a Rhythm Source and Rhythm Clip and enable Source Weaving. On the same actor's **Rhythm** page, knob 5 selects **Rhythm Relation**, and knob 6 sets **Follow Amount**. These controls are also available through the shared Remote UI. Source Expression retains its donor and ducking controls.

| Setting | At 100% Follow Amount |
| --- | --- |
| Follow | The actor takes its rhythm from the selected donor. |
| Answer Offbeats | The actor keeps its own attacks in the first half of each quarter. In the second half it plays the donor's attacks. |

Count **1-and-2-and**. Put the actor on the numbers and the donor on the “ands” to hear the exchange. With no donor attacks in an offbeat window, that window stays quiet at 100%. Lower Follow Amount blends the two patterns deterministically. Zero keeps the actor's own rhythm. Pitch, voicing and articulation still belong to their assigned sources.

Older saved sets open in Follow. Switching the relation preserves settings for MIDI Event Heads, recorded head motion and ducking. The same routing rule applies to ordinary clips and supported generator playback.

With hbclean.378, a recorded Event Heads performance can keep either rhythm relation and any Follow Amount when baked to an editable clip. [Record and bake the offbeat answer](head-motion-record-bake.md)

## Hold a chord through the change

For Auto Chord followers, choose **Together** playback and **Retrigger Held → Preserve Common**. Hold a C major chord and move the conductor to Csus4. C and G sustain while E releases and F attacks. A fresh pad strike still articulates the whole chord. [HarmonyBus controls and example](https://github.com/douglasmason/harmonybus/blob/main/docs/common-tone-continuity.md)

The desktop suites exercise rendered MIDI, recording into an empty destination, restoring the seed, reopening the set and retaining the other routing controls. Physical Move timing and audible crackles require a device capture. [On-device audio check](automatic-audio-check.md)
