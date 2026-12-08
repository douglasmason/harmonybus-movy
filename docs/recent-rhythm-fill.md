# Play a Comp clip with the rhythm you just tapped

Use **hbclean.372 or later** for the pad-to-Clips workflow below. In .371, opening Clips from a play view cleared the phrase. In .372 you can open Fill and return to playing on the same track with the take still available.

Movy hbclean.371 adds **Recent** to the rhythm selector in **Clips → Fill**. A melodic pitch clip supplies its notes, chord groups and saved harmonic input. The taps supply their onset times, accents and gate lengths. A filled Comp clip can then follow a new conductor chord.

1. Have a Comp pitch clip ready. The **Quarters** library style is an easy one to hear. Play two short taps and a longer accent on a melodic or drum track, then release them. Keep the same track and transport state while opening Fill so Capture still holds the phrase.
2. In **Clips Setup**, turn **K5** to open Fill. Use **K1/K2** for the pitch track and clip. Set **K6** to **Seq** or **Fit**. Use **K3** for the track you tapped and turn **K4** one click left from **C1** to **Recent**.
3. Pick the destination length with **K5** and **Own** with **K7**. Tap an empty pad on the Comp row to write the clip. An occupied pad replaces that clip. One Undo restores it.
4. Launch the filled clip and change the conductor chord. The rhythm repeats while Comp follows the harmony.

**Stopped transport** puts the first tap on beat one. Movy measures the gaps and gates against the current song tempo at 96 ticks per quarter. **Running transport** keeps the position of the first tap within the bar, including a rest before it. In either case the phrase repeats in whole bars through the last release. Waiting after playing adds no extra bars.

Simultaneous taps contribute their strongest accent and longest gate. In Seq, each distinct onset advances one whole pitch group. In Fit, each onset selects a pitch group by its position within the destination. Existing pitch and rhythm rotation, preview memories and Undo work with Recent. Using Recent leaves the underlying taps available for another Fill or ordinary Capture while the same take is active.

If the preview reports a held note, release it. If you add more taps after the preview, touch a Fill knob to refresh before writing. Changing track or transport, starting a new take after a long gap, or using ordinary Capture can replace or clear the history. [Clip Fill controls](clip-fill.md)
