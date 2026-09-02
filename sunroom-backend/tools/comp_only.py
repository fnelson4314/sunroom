"""ONE composite for a saved session, no AI credits.

    python tools/comp_only.py <session_id> out.jpg

The payload comes from tools/comp_harness.py — the one builder every harness
imports. This file used to carry its own copy and drifted: it only knew the
2-wall "_5pt" key, so every 3-wall (_6pt) and 1-wall (B) capture 400'd.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from tools.comp_harness import render_composite

jpeg, j = render_composite(sys.argv[1])
Path(sys.argv[2]).write_bytes(jpeg)
print("fit:", j.get("fit"), "| combo:", j.get("combo"))
