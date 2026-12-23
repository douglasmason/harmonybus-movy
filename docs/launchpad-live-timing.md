# Launchpad input priority and live audio timing

Use Movy 0.34.1-hbclean.386 with HarmonyBus 0.2.331. Existing Sets and controller assignments are unchanged.

## What changed

- Pending Launchpad and FM1 notes now go to the engine before display work. In a repeatable Chord Play test, a press, release and second press reached the engine before all eight reads that previously ran first. A simulated 7 ms panel delay no longer delayed that batch. Physical pad-to-sound time remains unmeasured.
- If a busy engine fills the 256-event queue, a held direct MIDI note on a different track still receives its release. Regression tests cover Launchpad X, Mini MK3 and Legacy.
- The shared queue keeps one send opportunity per UI tick. A Remote Harp gesture arriving after an early send goes first on the following tick. Launchpad visual updates wait while the queue is busy.

## Check while playing

1. Load the affected Set and finish recording. Open **Shift + Step 12**, then turn the jog once to **Audio**.
2. **Hold Shift and click the jog** to open **Live Check**. Release Shift and click again to start. Playback stays under your control. This check adds no test tone and records no sound.
3. Wait for the countdown, press **Back** and play normally for 35 seconds. Try repeated notes and quick chord changes. To measure Launchpad input, choose a Movy-hosted track. Note when you hear a crackle or feel a delayed attack.
4. Return with **Shift + Step 12**. Photograph the result or retrieve the saved `audio-check-*.json` in `/data/UserData/schwung/`. A jog click during the run cancels the check.

For a comparison, run the same passage with the same Set, track and tempo on Move alone, then with Launchpad X. Keep browser activity and microphone listening the same. A separate idle run can help isolate crackles between notes. Use [the offline reader](audio-check-reader.md) to compare two live checks.

## Read the screen

| Field | Meaning |
| --- | --- |
| GAP / LATE | Largest interval between audio callbacks in microseconds and count above 1.5 block periods |
| WORK / OVER | Peak callback work in microseconds and count over the block budget |
| LP WAIT / DRAIN | Highest waits in milliseconds from the first queued Launchpad note edge to the first send attempt and to a fully drained shared queue |
| LP BURSTS / CUT | Completed groups of queued edges and groups cancelled or unfinished at the end |

Drain time includes retries and other controllers. The two peaks can come from different groups. A missing peak means no completed group was measured. Direct MIDI, Move pads and time before enqueue are outside this measurement. Launchpad timing follows the UI's first and last observations of the native check, so the boundaries can differ by a status poll. Callback delays alone cannot establish an audible click or speaker latency.

A plain jog click on Audio still opens the [test-tone check](automatic-audio-check.md). Shift-click on the main CPU meter still opens the [preview comparison](preview-ab-test.md).
