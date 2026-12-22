# Reviewing HarmonyBus navigation on Move

Start with a musical intention. For example, ask a player to choose which track supplies the harmony. Let them try it before naming a group. The first group they enter and the knob they eventually choose answer different questions.

## Run the review

Use the same pinned sources, environment variables and browser build as the comprehensive Movy workflow. In a checkout where the prepared upstream tree is named `movy`, run the following from the integration repository.

```sh
export HARMONYBUS_ROOT="$PWD/harmonybus"
export SCHWUNG_ROOT="$PWD/schwung" SCHWUNG="$PWD/schwung"
export HB_MODULE="$HARMONYBUS_ROOT/modules/harmonybus/module.json"
node --test tests/navigation-review/review.test.mjs
(cd movy && node ../tests/navigation-review/run.mjs . ../navigation-review)
```

For a side-by-side review, pass an earlier `snapshot.json` as a third argument to the runner. Use a different output folder for each build. A historical build can report collisions and exit with status 1 after writing its snapshot.

Open `HarmonyBus_Navigation_Review.html` offline. The comprehensive GitHub workflow also collects the report, the machine-readable findings in `review.json`, and the panel captures in `snapshot.json`. These files stay outside the install package.

## What the checks cover

The existing Session regression boots the real Move dispatcher with simulated ports, instrument data and track 4. The review selects each mode through Session and uses a direct jump only to establish the first playing panel. It turns the jog, presses it to enter a group and visits each settings panel separately. Back must return to that group's highlighted row. A second Back must restore the last playing panel in the same mode. Grid starts after Overview. Field terrain has four flat pages and a fixed header. Other Field views, Clips, Remote UI and Launchpad are outside this review.

The runner checks the selected row width, menu pixels, header and footer pixels in both fonts. Repeated visible titles within a group, empty or duplicate sibling group names, missing task destinations and broken navigation fail the check. A page number alone does not distinguish two titles. Unambiguous truncation is reported for inspection. Each task in `review.mjs` pins a stable group, level, parameter and knob independently of the display text. Add a task for each new user goal and check existing tasks before accepting moved controls.

The report also highlights sparse opening pages with at most two occupied slots, groups longer than eight panels, and short names contained in a longer sibling name. These are review prompts. A focused page can have only two knobs. A long group can work well when its order is predictable. Forward jog distance begins on the first playing panel and excludes choosing the mode, entering Grid from Overview, editing the target and returning. Remembered pages and shortcuts can be faster.

## How to run a usability session

1. Start in **Find a control** before looking at Findings. Give the player the task without hints. The list displays every group plus a Main panels choice to isolate the wording from scrolling. Page images come from the compiled renderer. Choosing a knob records a guess without editing parameters.
2. Record where the player expected the control to be. A wrong first group suggests a naming or grouping problem. A correct group followed by several wrong panels suggests a heading or ordering problem. A wrong knob on the right page calls for reviewing its short label.
3. Export the session before closing the file. Results include the first choice, groups and panels tried, wrong knobs, reveals and optional notes. The export covers completed or revealed tasks. It stays local. Treat a revealed answer as assisted. A repeat run after seeing the answer measures recall.
4. Repeat important tasks on a physical Move during playback. Check jog feel, the displayed cue, return to the original performance context and unintended edits. Compare with the existing [local usage report](interface-usage.md) if available. A long path or repeated gesture alone cannot establish confusion.

## First decisions to test

- In Chord Play, compare the previous **Setup** with **Track Roles** for track assignment. Keep **Conductor Setup** separate for the conductor's musical settings. Check whether **Voicing & Output** and **Melody Sound** lead to the expected parts.
- In Normal Play, ask for timing humanization and a sequence position input separately. Both live under Mapping. Check whether a player expects the first destination under Timing & Root. Preserve the sequence input pair and its existing assignment while testing names.
- In Joint Play, compare finding a part's source with choosing how that part records. The latter lives in Recording. Repeated visits to Melody for both tasks would be useful evidence for a change.
- Check whether the player finds the primary font on the first HB Settings page or tries Display, which currently holds pad settings.

Keep the review separate from live playback. It adds no on-device instrumentation and changes no stored project data.
