"""Connect Launchpad X and Mini MK3 side buttons to the Move MIDI router."""
from pathlib import Path


def patch_external_mode_actions(root: Path) -> None:
    """Register the forwarder once the router has initialized its controls."""
    path: Path = root / 'src/midi/router.ts'
    source: str = "import {setLaunchpadActionForwarder} from '../surfaces/launchpad.js';\n" + path.read_text()
    source += "\nsetLaunchpadActionForwarder(onMidiMessageInternal);\n"
    path.write_text(source)
