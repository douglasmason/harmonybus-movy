# Play the conductor chord as a harp

HarmonyBus 0.2.330 and Movy 0.34.1-hbclean.375 add **Chord Strings** to Follower Content. Each input key picks one voice of the current voicing. You choose the attacks, order and spacing. A slow brush and a fast brush across the same four strings play the same pitches with different timing.

## Try it

1. Play or queue a Cmaj7 on the conductor. Open **Follower generators → Chord harp** in Movy's Tool Remote UI or the [browser workspace](../dev/local/README.md). Choose **Comp**, **Bass**, or **Melody**.
2. Press **Use Chord Strings**. This selects the content mapping, turns Chord Mode and the rhythm generator Off, and selects Together for arp playback. One Undo restores the previous settings. Release any active chord-operation override. The strings light up when the follower has valid harmony.
3. With Follow Detected, root inversion and neutral register, brush the first four strings to play **C4, E4, G4, B4**. Reverse from B to E to rearticulate G and E. Tap C and G with separate fingers to skip E. Lift one finger to damp the strings it owns.
4. Hold all four strings and change the conductor to Cm7. With **Retrigger Held** on, E goes to E♭ and B to B♭. C and G keep ringing. Turn it off to hear the old voicing decay over the new harmony. The labels always show what the *next* pluck will play.

| Surface | Gesture and register |
| --- | --- |
| Move | On the follower, use ordinary note input with **Chromatic 4ths**. Each horizontal step advances one string. The next row starts five source steps higher. Rows overlap, so the same string is reachable from two places. |
| Launchpad | Use the follower's chromatic layout on the playing area. More pads give access to more source keys. Existing operation and modifier assignments still use their configured pads. |
| Remote UI / browser | Sixteen vertical strings, up to eight separate fingers. A horizontal sweep plucks each crossed string in order. Reverse to re-pluck or lift and tap elsewhere to skip. A second finger can keep a shared string ringing after the first lifts. |
| External keyboard | Select the configured USB input channel and the follower track. MIDI 60 addresses the first voice. Adjacent semitones walk through the voicing. Use the conductor track for ordinary harmonic input. |

In the touch editor green marks the last string under each finger, cyan marks strings that finger is sustaining and blue shows release decay. These are contact indicators. A held note using Ring can differ from its current label. A pressure-capable touch supplies attack velocity and pressure changes at the resting string. Mouse input uses velocity 96. Crossing speed determines the time between delivered events when events arrive separately. A very fast unsampled swipe delivers its missing pitches in order in the same batch.

Open and spread voicings retain their voice order. Each repeated cycle starts in the next octave that clears the preceding voicing. At MIDI's pitch limits the mapping folds by octaves. Physically played input can fall back to the source pitch before a conductor harmony is available. The web strip waits for the conductor. Finger lift, loss of focus and leaving the editor release touched notes. A missing client expires after 900 ms on a running controller. Multiple owners of the same string share a gate.

### Hold a string on two controllers

With hbclean.376, hold a string on Move and then touch the same string on the Remote UI or Launchpad. Release either one. The note rings until the other releases. Recording writes one source note, with the first player's velocity and the entire held duration. The same rule covers overlapping normal pads, Joint Play and routed surface notes on the same track and source pitch. A second track can play the same pitch independently. Ordinary step entry retains its separate capture decision.

The Remote UI queues gestures on the shared controller's 50 ms poll. Distinct crossings can arrive in one batch when brushing quickly. See the [desktop stress comparison and hardware measurement procedure](audio-check-reader.md#chord-strings-cloud-and-simultaneous-surfaces).

For the comparison with existing Clip Variation, cloud controls, external MIDI and upstream Movy, see the [interaction and firmware audit](firmware-interaction-audit.md).
