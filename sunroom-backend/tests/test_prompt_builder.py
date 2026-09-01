"""Self-check for prompt_builder config-consistency logic.

Run: venv/Scripts/python.exe test_prompt_builder.py   (needs .env for the
supabase import; no network is hit — selected_option_ids is always empty).

Covers the fixes from the 2026-07-12 session:
  1. transom fragment only when a rendered wall has a transom PANEL TYPE
     (old code substring-matched the JSON, which always contains
     "unitTransomHeights" -> fragment on every render).
  2. combo-aware gable orientation wording (TODO item 3).
  3. door description repeated at the end of the wall clause (TODO item 1).
"""
import json

# app/ lives one level up now that this file is in tests/ (or tools/).
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.prompt_builder import build_prompt


def walls_json(*walls) -> str:
    return json.dumps(list(walls))


def wall(wid, panel_types, door_styles=None, **kw):
    w = {
        "id": wid,
        "widthFt": "10",
        "heightFt": "8",
        "units": len(panel_types),
        "panelTypes": panel_types,
        "unitMaterials": [{} for _ in panel_types],
        # These keys are ALWAYS present in real payloads — the old transom bug.
        "unitTransomHeights": ["" for _ in panel_types],
        "unitKneewallHeights": ["" for _ in panel_types],
        "unitDoorStyles": door_styles or ["sliding" for _ in panel_types],
    }
    w.update(kw)
    return w


def prompt(wd, **kw):
    pos, _neg = build_prompt([], wall_data=wd, **kw)
    return pos


def main():
    # 1a. No transom panels anywhere -> NO transom fragment, despite the
    #     unitTransomHeights key being present in the JSON. BUT the always-on
    #     panel-integrity constraint must still be there — removing it with the
    #     transom fix was the 2026-07-12 "walls all over the place" regression.
    p = prompt(
        walls_json(wall("A", ["fixed_glass"]), wall("B", ["fixed_glass"])),
        roof_style="studio", wall_system="4_inch", wall_combo="AB",
    )
    assert "transom" not in p.lower(), f"spurious transom fragment: {p}"
    assert "not divided, not split into sections" in p, f"anti-split constraint lost: {p}"

    # 1b. A transom panel type -> fragment present.
    p = prompt(
        walls_json(wall("A", ["fixed_tk"]), wall("B", ["fixed_glass"])),
        roof_style="studio", wall_system="4_inch", wall_combo="AB",
    )
    assert "single continuous horizontal glass band" in p, p

    # 1c. Transom only on a HIDDEN wall (C, not rendered in AB) -> no fragment.
    p = prompt(
        walls_json(
            wall("A", ["fixed_glass"]),
            wall("B", ["fixed_glass"]),
            wall("C", ["fixed_transom"]),
        ),
        roof_style="studio", wall_system="4_inch", wall_combo="AB",
    )
    assert "single continuous horizontal" not in p, f"hidden-wall transom leaked: {p}"

    # 2. Gable orientation follows the combo.
    ab = prompt(
        walls_json(wall("A", ["fixed_glass"]), wall("B", ["fixed_glass"])),
        roof_style="gable", wall_system="4_inch", wall_combo="AB",
    )
    assert "gable end faces the camera" in ab, ab
    bc = prompt(
        walls_json(wall("B", ["fixed_glass"]), wall("C", ["fixed_glass"])),
        roof_style="gable", wall_system="4_inch", wall_combo="BC",
    )
    assert "parallel to the front wall" in bc, bc

    # 3. Door emphasis: affirmative-only repetition with an exact count. The
    #    negation-laden per-unit description must appear exactly ONCE — repeating
    #    "not a hinged entry door" doubled the "hinged entry door" noun and FLUX
    #    painted hinged doors (2026-07-12 regression).
    p = prompt(
        walls_json(wall("B", ["fixed_glass", "door"], door_styles=["sliding", "sliding"])),
        roof_style="studio", wall_system="4_inch", wall_combo="BC",
    )
    assert "The structure has exactly one door" in p, p
    assert "tall dark vertical pull handle" in p, p
    assert p.count("hinged entry door") == 1, f"negation noun duplicated: {p}"

    # 4. Screen room unaffected: screen lead + screen transom detected via type.
    p = prompt(
        walls_json(wall("B", ["screen", "screen_door"]), wall("C", ["screen_t"])),
        roof_style="studio", wall_system="2_inch", wall_combo="BC",
    )
    assert p.startswith("SUNRM") and "screened porch" in p.lower(), p
    assert "single continuous horizontal screen mesh band" in p, p
    assert "single uninterrupted screen mesh panel" in p, p  # integrity, screen wording

    # 5. Judge focus: the judge must see the STRUCTURE part of the prompt, not
    #    the roof boilerplate the old desc[:1200] truncation handed it.
    from app.judge import _focus_desc
    p = prompt(
        walls_json(wall("B", ["fixed_tk", "door"], door_styles=["sliding", "sliding"])),
        roof_style="gable", wall_system="4_inch", wall_combo="BC",
    )
    focused = _focus_desc(p)
    assert focused.startswith("Sunroom structure:"), focused[:80]
    assert "transom" in focused and "door" in focused, focused

    # 6. THREE-WALL CAPTURE ("ABC"). The renderer draws all three walls for a
    #    _6pt capture (server.js forces combo="ABC"), so the prompt has to name
    #    all three, in their real positions, and orient the gable the way
    #    scene.html actually draws it.
    #
    #    Before this case existed, "ABC" fell through to the "BC" table: wall A
    #    was dropped from the description, B was called the left side wall and C
    #    the front wall (both wrong), and a gable job was told the ridge ran
    #    across the view while the composite drew the gable end pointing at the
    #    camera.
    three = walls_json(
        wall("A", ["fixed_glass"]),
        wall("B", ["fixed_glass"]),
        wall("C", ["fixed_glass"]),
    )
    p = prompt(three, roof_style="gable", wall_system="4_inch", wall_combo="ABC")
    assert "left side wall" in p, f"wall A missing from a 3-wall prompt: {p}"
    assert "front wall" in p, f"wall B missing from a 3-wall prompt: {p}"
    assert "right side wall" in p, f"wall C missing from a 3-wall prompt: {p}"
    # Gable must match gableOnFront=true in scene.html.
    assert "gable end faces the camera" in p, f"3-wall gable orientation: {p}"
    assert "sits over the left side wall" not in p, f"BC gable wording leaked: {p}"

    # The pair combos keep their old behaviour: a hidden wall stays hidden.
    p = prompt(three, roof_style="gable", wall_system="4_inch", wall_combo="BC")
    assert "right side wall" not in p, f"BC must not describe three walls: {p}"
    assert "sits over the left side wall" in p, f"BC gable wording lost: {p}"

    # An absent combo must NOT be guessed as ABC — a 3-wall room shot as a
    # 2-wall L has the same wall set and renders only one pair. The renderer
    # reports what it drew and tasks.py rebuilds from that.
    p = prompt(three, roof_style="gable", wall_system="4_inch", wall_combo=None)
    assert "right side wall" not in p, f"ABC must be explicit, never inferred: {p}"

    print("test_prompt_builder: all checks pass")


if __name__ == "__main__":
    main()
