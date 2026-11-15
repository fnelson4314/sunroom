"""Siding match (being tested, not live): when every wall carries `sidingHex`,
the gpt instruction names that colour where it used to say WHITE siding, and
without it the instruction is exactly today's.

    ./venv/Scripts/python.exe tests/test_siding_name.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.prompt_builder import build_gpt_instruction, siding_name  # noqa: E402

# Nearest names, on the colours the paid run used.
assert siding_name("#B6BABB") == "light grey"
assert siding_name("#3D4346") == "charcoal"
assert siding_name("#5B6D97") == "slate blue"
# A near-neutral mid-dark grey is GREY. With nothing between "grey" (L 65) and
# "charcoal" (L 35) it came out "slate blue", and the paid run on 5e2517df
# painted the kneewall bluer than the house. And "dark grey" itself came back
# darker than the house, so it is said one step lighter.
assert siding_name("#6A7078") == "grey"
# A brick tap has somewhere to land that is not "charcoal" (the gap the paid
# run found in the list).
assert siding_name("#5B463D") in ("dark brown", "brown")
# A WARM neutral keeps its undertone (12c9653c, 2026-10-30): #A9A599 was
# "grey" and the model painted a blue-grey kneewall beside greige siding.
# A true neutral grey (27237039) stays grey.
assert siding_name("#A9A599").startswith("greige"), siding_name("#A9A599")
assert siding_name("#8F877B").startswith("taupe")
assert siding_name("#999C9A") == "grey"


def walls(siding=None):
    w = {
        "id": "B",
        "panelTypes": ["oper_kneewall", "oper_kneewall"],
        "unitDoorStyles": ["", ""],
        "unitMaterials": [{"kneewall": "solid", "kneewallSolidStyle": "vinyl"}] * 2,
    }
    if siding:
        w["sidingHex"] = siding
    return json.dumps([w])


plain = build_gpt_instruction(wall_system="4_inch", wall_data=walls(), visible_walls=["B"])
named = build_gpt_instruction(
    wall_system="4_inch", wall_data=walls("#B6BABB"), visible_walls=["B"])

assert "white vinyl lap siding" in plain, plain
# A matched colour (user, 2026-11-06): COPY the house's siding. No colour name
# (it drifted the model) and no material name (it draws our generic board).
from app.prompt_builder import _KNEE_COPY, _ACCENT_COPY, COPY_HOUSE  # noqa: E402

assert _KNEE_COPY in named and named.index(_KNEE_COPY) < named.index("Change ONLY"), named
assert "light grey" not in named and "vinyl" not in named, named
assert "house's own siding" not in plain and COPY_HOUSE not in plain
# Nothing else moves: only the material sentence is swapped.
assert named.replace(_KNEE_COPY, "They are white vinyl lap siding (closely spaced "
                     "horizontal lap courses with shadow lines). ") == plain, named
# A solid wing in the house's siding gets the same copy sentence.
ww = json.loads(walls("#B6BABB"))
ww.append({"id": "A", "panelTypes": ["fixed_glass"], "unitDoorStyles": [""],
           "unitMaterials": [{}], "sidingHex": "#B6BABB",
           "gableGlass": {"enabled": True, "glassType": "solid", "solidStyle": "hardieboard", "count": 2}})
wing = build_gpt_instruction(wall_system="4_inch", wall_data=json.dumps(ww),
                             roof_style="studio", visible_walls=["A", "B"])
assert _ACCENT_COPY in wing, wing
# A malformed value is ignored rather than named.
assert build_gpt_instruction(
    wall_system="4_inch", wall_data=walls("grey"), visible_walls=["B"]) == plain

# A patio cover has no walls, so its colour rides in roofOnlyOpts: the parser
# keeps a valid one and drops anything else, and a clad cover's solid panels
# say their colour.
from app.tasks import _parse_roof_only_opts  # noqa: E402

assert _parse_roof_only_opts(json.dumps({"sidingHex": "#5B6D97"}))["sidingHex"] == "#5B6D97"
assert "sidingHex" not in _parse_roof_only_opts(json.dumps({"sidingHex": "blue"}))
assert "sidingHex" not in _parse_roof_only_opts("")


def cover(style, hex_=None):
    opts = _parse_roof_only_opts(json.dumps(dict(
        solidStyle=style, wingLeft=True, **({"sidingHex": hex_} if hex_ else {}))))
    opts["gable"] = False
    return build_gpt_instruction(wall_system="", wall_data="[]", roof_style="roof_only",
                                 roof_only_opts=opts)


assert "copy the house's siding exactly" in cover("vinyl", "#5B6D97"), cover("vinyl", "#5B6D97")
assert "slate blue" not in cover("vinyl", "#5B6D97")
# 850: the cap test_gpt_prompt sets for a prompt that states a needed fact.
assert len(cover("vinyl", "#5B6D97")) < 850, len(cover("vinyl", "#5B6D97"))
# No colour, or a smooth panel: exactly today's wording.
assert cover("vinyl") == cover("vinyl", None)
assert "lap siding" not in cover("vinyl")
assert cover("panel", "#5B6D97") == cover("panel")

print("test_siding_name: ok")
