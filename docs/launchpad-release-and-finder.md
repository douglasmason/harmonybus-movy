# Launchpad releases and Scale Finder efficiency

Use Movy 0.34.1-hbclean.385 with HarmonyBus 0.2.331. The update keeps existing Sets, musical settings and controller assignments.

## Launchpad

- Hold a note in Normal Play, switch to Grid Sequencer or Cloud, then lift your finger. The original pitch and track receive the release. Grid stays unchanged. A held top-row operation also ends on its original page.
- A fresh press after a missed release stops the old note before starting a Grid or Cloud gesture. Switching profiles cancels pending Launchpad Grid edits while preserving controls held on Move. Field Play still cancels notes when you enter it.
- Changing or reloading a Set cancels pending Launchpad notes before the new Set loads. Even when both Sets use the same keyboard layout and track, the first new note uses the correct track. When Move assigns a permanent ID to the current Set, held notes keep playing.

## Scale Finding

Copy uses the standard dim and bright button states. Move, Launchpad and the display share one ranking until the tonic, manual constraints or effective pitch evidence changes. K7 selection, automatic following and the Copy rules are unchanged.

| Work measured across 500 simulated updates | .384 | .385 |
| --- | ---: | ---: |
| Redundant Copy light messages after settling | 1,000 | 0 |
| Scale rankings with unchanged evidence | 1,000 | 0 |
| Rankings with new evidence on each update, including Launchpad controls and the display | 2,500 | 500 |

These are counts from the compiled UI running in desktop QuickJS. Physical USB delivery, playing latency and audible crackles still require a Move and controller.

See [Launchpad controls](launchpad.md) and [Scale Finding](scale-finding.md).
