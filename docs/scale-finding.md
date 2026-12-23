# Scale Finding

Scale Finding is the silent Session view after HB Settings. The 4×8 pad
surface never emits instrument notes or records clip data. Copy commits the
**tonic AND the scale** together by calling conductor track 1's existing
HarmonyBus `key_center_tonic`, `key_center_explicit_scale`, and
`key_center_apply=Apply` operations. It never changes follower input scale.
X clears the preview and listening evidence. The committed key and manual
note overrides stay in place.

## Layouts and controllers

Turn **K5** to switch among the three layouts. Latched notes and microphone
evidence carry over. Turn **K8** to change the reference tonic.

- **Family** shows four seven-note families and their modes. K1–K4 change
  families. Tap K7 to arm the next supported pad for a one-shot key change.
  You can also hold K7 and press the pad. Tap K7 again to cancel an unused arm.
  The white tonic *column* persists regardless of focused track and the
  selected pad is play-green. Unmapped native rotations are refused.
- **Piano** uses the lower pair of rows for temporary held notes and the
  upper pair for notes you can toggle on and off.
  Black-key gaps are inert. Repeated C serves as octave reference.
- **Inline** repeats twelve chromatic pitches on the lower and upper pairs
  of rows with the same hold and toggle behavior. Extra pads are inert.

In Piano or Inline, hold **K7** and press a pitch pad to make it the tonic,
or tap K7 first and then press the pad. White indicates tonic and green
indicates selected notes. Turn **K7** to browse scale candidates. Turning
preserves the arm state you had before touching the knob.

Touch **K1** in either of these layouts to add the selected track's recent
melodic inputs as editable pitch classes. The leftmost top Launchpad button
and **Add last phrase** in the browser studio perform the same action. Enter
Finder directly after playing, then use Back to return with the original
phrase still available for Capture. [Example and history semantics](open-xy-open-field-evaluation.md#try-the-change)

## Knob taps and microphone controls

Tap by touching and releasing without turning. K5 and K6 open or close
their panes on release. A turn edits the control in the current view.

| Control | Tap | Turn on the main screen |
| --- | --- | --- |
| K5 | Open or close Note Overrides | Switch layouts |
| K6 | Open or close Audio Input Diagnostics | Adjust the microphone window from 0.12 to 16 seconds |
| K7 | Arm or cancel the next pad action | Browse candidates in Piano or Inline |

In **Note Overrides**, turn K1–K6 to set each pitch to Auto, Require or
Exclude. K5 and K6 edit E and F on page one, B♭ and B on page two.
Turn K7 to change pages. In **Audio Input Diagnostics**, turns leave
the settings unchanged.

Tap **Sample** to start or stop listening, or hold it to listen until
release. Its LED is bright while listening, dim when ready and dark when
unavailable. Stop listening to freeze the evidence and candidate ranking.
You can also browse while listening. Press **Copy** to apply the selected
tonic and scale.
**Loop** is reserved. Capture, Shift, Undo/Redo, Play and Record retain
their usual functions.

## Candidate matching

In Piano and Inline, **Auto** follows the best match. Turn **K7** to choose
a scale. The display shows **Chosen** and keeps that scale even if another
match moves ahead of it. Hold a temporary note to check it against your
choice. A conflict marks the scale with **!** and blocks Copy. Release the
note to remove the conflict.

**X** clears the evidence and returns to Auto. Changing the tonic or layout,
editing latched notes or overrides, adding new notes from a phrase, and
reopening Finder also start a new search. The browser's **Follow best match**
returns to Auto while keeping the evidence. Tapping a candidate selects it by
tonic and scale. If the displayed match changed before Apply arrived, select
the intended scale and press Apply again.

The ranker uses scales supported by the HarmonyBus engine. It favors scales
that cover the selected pitches and penalizes extra notes. Manual selections
and overrides determine compatibility. Microphone evidence affects ranking.
Compatible matches appear first. Copy requires at least one pitch that
counts toward the ranking or a manual note constraint. The native catalog
includes both half-whole and whole-half diminished scales.
Modulations, chromatic approaches and borrowed chords can all affect the result.

## Microphone acquisition and privacy

**Browser studio** can analyze its local microphone after the user explicitly
presses Sample or the on-page Start Listening button and grants permission.
The analyzer uses bounded 8192-point FFT frames on its own analyzer node,
maps harmonic evidence to twelve pitch-class values, and sends only a
12-number normalized chroma snapshot to the *local* Movy browser engine
approximately 11 times/second. Raw microphone samples are not persisted,
sent to HarmonyBus, or forwarded to an external device/service. The mic
source is never connected to speaker output.

An exponential accumulator is weighted by the K6 aggregation window.
Five stable palette levels are used to avoid overwhelming Move's LED queue;
white tonic and manually selected green notes take priority over intensity.
The window is an aggregation time constant, not a hard-cutoff buffer size.
A long window helps with sparse melodies but can retain earlier key material.
The analyzer is not a guaranteed polyphonic chord transcriber: loud harmonics,
room noise, speaker bleed and percussive transients can create false positives.

The browser immediately disconnects and closes its microphone stream on
Stop, mode exit, browser engine suspension, tab hiding, page unload or
disconnect. The production sequencer refuses microphone chroma when it is
not listening or Scale Finding is inactive. The Sample LED also indicates
unavailability when no microphone provider exists.

**On Move**, listening requires host audio input and the native analysis
worker. Tap K6 to [check input levels and analysis status](move-mic-diagnostics.md).
The [native input path](move-mic-realtime-safety.md) reports measurements
through the existing status updates. Input levels and audio performance
still need verification on physical hardware.

## Verification

`hb-scale-finding.mjs` validates the silent pad surface, persistent family
tonic colors, key application, pitch-class evidence, ranked preview,
aggregation-window EMA, microphone stop retention, clearing and mode exit.
It also replays touch, turn and release messages through the Move input
dispatcher for K5–K7, including editing the override pages.
