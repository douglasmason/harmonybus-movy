# Read saved queue/audio checks

The offline reader summarizes an existing `movy-audio-check-v1` report. It does
not connect to the Move, start a test, or change playback. It requires Python
3.10 or newer, with no additional packages or device update.

From the repository root:

```sh
python3 tools/audio-check/analyze.py "/path/to/audio-check-123.json"
python3 tools/audio-check/analyze.py "/path/to/audio-check-123.json" --json
```

Both commands leave the input untouched. The first prints readable text; the
second emits `movy-audio-check-summary-v1` JSON. Invalid or unsupported reports
exit with status 2 and an error on stderr. Worker/isolation reports use separate
formats and are not accepted as quick checks.

## Compare a baseline with an experiment

```sh
python3 tools/audio-check/analyze.py "/path/to/launchpad-on.json" --baseline "/path/to/baseline.json"
python3 tools/audio-check/analyze.py "/path/to/launchpad-on.json" --baseline "/path/to/baseline.json" --json
```

The positional file is the **experiment**; `--baseline` is the reference. Neither
file changes. JSON uses `movy-audio-check-comparison-v1` and retains both summaries
alongside the comparison. Use two live checks or two tone checks. The reader
rejects mixed pairs because the tone changes the audio workload.
Late/short intervals and over-budget callbacks are
normalized by their own counts; late groups use recorded elapsed time. Changes
are experiment minus baseline, in percentage points for percentages. Zero
baseline events do not produce an infinite ratio. Missing or zero exposure stays
unavailable. Incomplete captures have no comparable timing rates.

Peaks appear side by side without subtraction. Queue counts use each report's own
before/after changes, conditionally on the same loaded module within that capture.
Queue snapshots have no measured duration of their own, so those counts are not
normalized by the narrower engine timing window.
Lifetime totals from separate files are never subtracted, and shared conductor
counts are never summed. An observed HB version change disables queue subtraction;
reloading the same version can still go undetected. A successful handoff
intentionally clears the queue, so that counter alone is not a fault.

Compare the same Set and tempo, changing one workload at a time: Launchpad,
microphone listening, or paired browser observation. Repeat a baseline to check
for variation. From hbclean.322, reports include native build, Set UUID, tempo,
active track, keyboard mode/layout, Launchpad configuration/adapter activity,
track-hosting flags and native microphone state at both endpoints. HB versions accompany
the queue snapshots. Missing or differing context is flagged. Matching endpoints
do not prove settings or workload stayed unchanged in between. Host version,
browser subscription activity and audible symptoms still need separate notes.
The comparison does not assign an audio-quality score or infer the cause of a gap.

## Capture on the device

Load the affected Set, open **CPU** with **Shift + Step 12**, then turn the jog
to **Audio**. Choose the 35-second check that matches what you want to hear.

- **Live play** (hbclean.386 onward) — Hold **Shift** and click the jog, release
  Shift, then click again to start. The check leaves transport and instrument
  audio alone. Press **Back** and play the passage that usually causes trouble.
  To measure Launchpad input, use a track routed through the Movy engine.
- **Test tone** — Click the jog twice with Shift released. The tone temporarily
  replaces Movy's local stereo output while the processing workload continues.
  Native Move instruments may still sound. See [what the tone check covers](automatic-audio-check.md).

Return to **CPU** for the result.

Once the screen confirms the save, download `audio-check-*.json` from
`/data/UserData/schwung/`. Keep the original report for review. If saving fails,
photograph the results instead. Capture behavior and queue counters are described
in [queue diagnostics](queue-diagnostics.md).

## Read the result

- **Build:** copied only if the report contains `engineBuild`. Reports before
  hbclean.322 omit it, so `unknown` is expected. The reader cannot determine the
  installed build from the checkout, counters, or timestamp. New native builds
  use the candidate source version (or explicit build version), not a lagging installer pointer.
- **Internal tone:** `disabled` during live play. Tone checks report
  `matched`, `mismatch`, `incomplete`, or `unavailable`.
  Matched requires a completed tone, checked samples, and zero mismatches. This
  checks the internal test tone, not the user's instrument waveform, host mix,
  driver, DAC, or speakers.
- **Callback timing:** field names ending in `Us` are microseconds; `elapsedMs`
  is milliseconds. `lateIntervals` counts callback intervals above 1.5 nominal
  block periods. `shortIntervals` counts those below half a period. Late groups
  join late observations within 100 ms. These are timing observations, not
  measured audible crackles or driver underruns.
- **At the largest interval:** the idle, preceding callback work, request work,
  largest individual request, and request key describe that interval. They are
  separate from the overall peak callback work and unrelated request maxima.
  A coincident request name does not establish the cause of a gap. JSON retains
  the raw nine-field request profile for further inspection.
- **Queue comparison:** reads the lowest-numbered track with supported
  diagnostics at both endpoints. The conductor counters are shared, so the
  reader never sums tracks. Differing sequential track snapshots and owner
  changes are called out. Status strings and both original selected snapshots
  remain in the JSON summary.

### Launchpad timing during live play

Reports with `mode` set to `live` include `launchpadTiming`. Each burst begins
with the first accepted Launchpad note-on or note-off and ends when the shared
input queue empties. Several notes can share one burst. `noteOns` and `noteOffs`
count accepted edges, including those in cancelled and pending bursts. The
Move display combines cancelled and pending bursts under **CUT**.

- `peakWaitMs` measures the longest wait for the first attempt to send queued
  input. `peakDrainMs` measures the longest time from the first edge until the
  queue empties, including retries and other controllers. These peaks can come
  from different bursts. They cover only `completedBursts` and stay unavailable
  when none finish. Zero means the events fell within the same millisecond.
- `incompleteFlushes` counts attempts that left work queued. A batch can succeed
  with more to send. `cancelledBursts` counts bursts interrupted by a Launchpad
  release fence or a backwards clock jump. `pending` marks an unfinished burst.

The clock starts inside Movy. It excludes direct MIDI, physical contact, USB
arrival time and speaker output. Callback peaks and Launchpad peaks alone cannot
show that the two happened together.

### Conductor queue

Queue counter changes are explicitly **conditional on the same loaded module
lifetime**. Version 1 has no lifetime identifier, so a reload can go undetected
even when every counter increases. A decrease in any counter or `maxLateBeats`
disables subtraction. Incomplete captures also never produce queue deltas.
Missing, null, or non-overlapping diagnostics mean unavailable, not zero.

`maxLateBeats`, `lastDueBeat`, and `lastActualBeat` remain lifetime observations;
the reader never subtracts them or attributes an old maximum to the capture.
Beat-based lateness can conceal a stalled beat clock. Recovery counts describe
requests to restore a missing selection, not why it disappeared. Queue snapshots
bracket the capture but are sequential and not sample-synchronous with timing.

The reader names the primary timing fields from the current 36-field audio
layout and tolerates the older 29-field layout with later fields unavailable.
The current quick-check writer uses 36 fields. JSON `null` at index 34 is normal:
the writer converts the textual request key to a number in that array and saves
the original string separately as `gapRequest`. Other missing metrics remain
unavailable. Use the original report for stage timings and additional evidence.

No anomalies in one capture means no measured anomaly in that window; it does
not establish that an intermittent audio problem is fixed.

## Test the reader

```sh
python3 -m unittest discover -s tools/audio-check -p 'test_*.py' -v
```

Fixtures are synthetic. Tests cover shared counters, missing diagnostics,
sequential reads, possible resets, incomplete captures, preserved lifetime peaks,
audio field positions, tone outcomes, and the read-only CLI. These tests do not
claim physical-device audio validation.

## Chord Strings, cloud and simultaneous surfaces

With hbclean.375 or later and its matched HarmonyBus installed in the **native development host**, run the following from this repository.

```sh
bash dev/local/setup.sh
node tools/audio-check/chord-string-stress.mjs
```

The script rotates three workloads through fresh native processor instances. Each workload renders 12,000 blocks of 128 frames using 44.1 kHz host timing. The busy workloads alternate a sixteen-string remote sweep with release, send four simultaneous Launchpad aliases, change the conductor, and update eight cloud contacts. The final condition also reads the voicing labels and the full native UI snapshot between batches. Each busy condition verifies 6,000 harp attacks. The optional argument selects an already-built native host directory.

| Desktop workload | Median render | p99 render | Longest render | Above 2.90 ms |
| --- | ---: | ---: | ---: | ---: |
| Quiet | 0.101 ms | 0.367 ms | 2.359 ms | 0 / 12,000 |
| Surface input and cloud | 0.228 ms | 0.626 ms | 6.149 ms | 2 / 12,000 |
| Surface input, cloud and UI reads | 0.229 ms | 0.645 ms | 22.027 ms | 5 / 12,000 |

These measurements include OS descheduling during native renders. RPC and UI commands are serialized between blocks. Their duration is reported separately. For the full workload the median group of input and read requests took 1.65 ms and p99 took 3.94 ms. The existing Remote UI action poll can group crossings into a 50 ms interval, so actual touch-to-sound time also depends on the controller tick, network and output device.

The desktop fixture uses production Movy and HarmonyBus with probe instruments. It drives the application faster than wall clock. Its outliers establish a reason to measure the physical rig. They cannot identify an audio dropout, attribute causation to the UI, or establish a physical device's worst case. Use [the on-device check](automatic-audio-check.md) to capture callback and scheduling intervals during the same gesture.

Repeating the same three-way comparison on hbclean.376 produced 2, 11 and 1 over-budget blocks respectively. In the full workload p99 was **0.472 ms** and the maximum was **5.122 ms**, alongside a quiet-run maximum of **17.270 ms**. All 6,000 expected attacks were present in each busy condition. The different ordering of the maxima between runs illustrates the effect of host scheduling on these wall-clock measurements.
