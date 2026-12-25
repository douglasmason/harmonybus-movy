# Launchpad first notes and host switching

Movy 0.34.1-hbclean.387 keeps HarmonyBus 0.2.331. Existing Sets, input layouts and controller profiles keep their current settings.

## Playing

- Ordinary Launchpad notes use the current pad map immediately, even on the first press after a track, key or layout change. LED colors and knob labels can catch up on the display tick.
- A first approach pad can still request one HarmonyBus preview to check that the selected instrument supports it. Both halves of the grid use that answer. A missing answer leaves the approach silent until the normal refresh succeeds.
- If you switch Tracks 1–4 between Schwung and Movy while holding a Launchpad pad, its pressure and release stay with the original instrument. The new destination receives new presses, even when another pad plays the same pitch. Preview data follows the selected host.

## What we tested

On a simulated Launchpad X, a first note on a newly selected track in .386 waited for a preview read and two preview setup writes. Injecting an 11 ms delay into that read delayed the press by 11 ms. In .387 the ordinary press made no preview or editor requests. A successful first load of the HarmonyBus editor went from ten metadata reads to three. Missing metadata still triggers a retry.

The routing tests cover Legacy, X and Mini MK3. These software checks cannot establish the change in physical pad-to-sound latency or audible crackles. [Live Check](https://github.com/douglasmason/harmonybus-movy/blob/main/docs/launchpad-live-timing.md) measures the queued portion of the path. Work before enqueue and direct MIDI are outside that timing window.
