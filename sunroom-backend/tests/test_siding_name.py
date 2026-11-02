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
assert "light grey vinyl lap siding" in named, named
assert "white vinyl lap siding" not in named
# Nothing else moves: the only difference is the colour word.
assert named.replace("light grey vinyl", "white vinyl") == plain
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


assert "slate blue vinyl lap siding" in cover("vinyl", "#5B6D97"), cover("vinyl", "#5B6D97")
# No colour, or a smooth panel: exactly today's wording.
assert cover("vinyl") == cover("vinyl", None)
assert "lap siding" not in cover("vinyl")
assert cover("panel", "#5B6D97") == cover("panel")

print("test_siding_name: ok")
