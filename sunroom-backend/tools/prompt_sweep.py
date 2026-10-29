"""What does every config actually SAY to the model?

    ./venv/Scripts/python.exe tools/prompt_sweep.py           # every config
    ./venv/Scripts/python.exe tools/prompt_sweep.py GABLE     # names matching

Free, no network, no credits, no Puppeteer. It solves a synthetic capture for
each config through the REAL solveScene, asks the REAL visibleWalls /
doorSpots / roofVisible what the renderer would report, and prints the
instruction build_gpt_instruction would hand gpt-image-2.

WHY THIS EXISTS. The whole standard this prompt is held to -- it may only
describe what is in the composite, and every claim must be true of every
visible bay -- is a statement about the CROSS PRODUCT of config and camera,
and a unit test only ever checks the cases someone thought of. Swept on
2026-09-19 it found three things the 1200-line suite did not:

  - roofVisible was being called with `spec.style`, a field parseConfig does
    not return, so the gable branch had been dead for a year. Every test in
    test_roof_visible.js passed, because they all call roofVisible directly
    with a style string -- a unit test cannot see its own call site.
  - two visible doors of one style, one with a transom and one without (an
    ordinary config: door_t on the front, door on the side), joined into a
    sentence that denied itself -- "...two glass panels ... under a separate
    glass transom panel ... and ... two FULL-HEIGHT glass panels...".
  - a screened porch's instruction called the structure a "sunroom" in the
    middle and a "screened porch" at both ends.

Each of those is now pinned in tests/test_gpt_prompt.py. Run this when you
add a clause, a panel type, a roof style or a camera rule, and READ the
output -- the thing to look for is a sentence that is merely true rather than
one that is useful, and a claim that quietly stopped being either.

The grid lives in tools/prompt_sweep/configs.js; add a config there.
"""
import json
import os
import subprocess
import sys
import textwrap

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
from app.prompt_builder import build_gpt_instruction  # noqa: E402

GRID = os.path.join(HERE, "prompt_sweep", "configs.js")
DRIVER = os.path.join(HERE, "prompt_sweep", "renderer_facts.js")


def main(only=""):
    out = subprocess.run(
        ["node", DRIVER, GRID], capture_output=True, text=True, cwd=HERE
    )
    if out.returncode != 0:
        print(out.stderr[-4000:])
        return 1
    # server.js logs "[render] ..." to stdout when it is required; skip it.
    facts = json.loads("\n".join(
        l for l in out.stdout.splitlines() if not l.startswith("[render]")))

    shown = 0
    for f in facts:
        if only and only.lower() not in f["name"].lower():
            continue
        shown += 1
        if f.get("error"):
            print("\n### %s  ERROR %s" % (f["name"], f["error"]))
            continue
        c = f["cfg"]
        ro = c.get("roofOnlyOpts") or {}
        if c.get("roofOnly"):
            ro = {**ro, "gable": c.get("roofOnlySub") == "gable"}
        ins = build_gpt_instruction(
            wall_system=c.get("wallSystem") or "4_inch",
            wall_color=c.get("wallColor") or "white",
            wall_data=json.dumps(c.get("walls") or []),
            roof_style=c["roofStyle"],
            roof_only_opts=ro,
            roof_visible=f["roofVisible"],
            visible_walls=f["visibleWalls"],
            door_spots=f["doorSpots"],
            screen_options=c.get("screenOptions"),
        )
        spots = (
            ", ".join(
                "%s@t%.2f bay %s/%s%s r=%s"
                % (
                    s["wall"], s["t"], s.get("index"), s.get("bays"),
                    " NARROWEST" if s.get("narrowest") else "",
                    s.get("widthRatio"),
                )
                for s in f["doorSpots"]
            )
            or "none"
        )
        print("\n" + "=" * 78)
        print("### %s  [%d chars]" % (f["name"], len(ins)))
        print("    combo=%s  visible=%s  camera=%s" % (f["combo"], f["visibleWalls"], f["cam"]))
        print("    roofVisible=%s   doors: %s" % (f["roofVisible"], spots))
        print("-" * 78)
        print(textwrap.fill(ins, 76))
    print("\n%d configs" % shown)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else ""))
