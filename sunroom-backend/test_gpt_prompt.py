"""Self-check for build_gpt_instruction() — the ACTIVE repaint prompt.

Two things it must get right, both of which cost a paid render if wrong:
  - the frame colour is stated (without it the model took colour purely from the
    pixels and repainted a tan composite charcoal);
  - the "match the house" siding clause appears ONLY for real siding. "panel" is
    the system's own always-white aluminium panel — pulling it to the house's
    colour would repaint a white skirt.

    python test_gpt_prompt.py        (no network, no credits)
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from app.prompt_builder import build_gpt_instruction  # noqa: E402


def wall_data(knee="panel", transom="panel", wing=None):
    w = {
        "id": "B",
        "panelTypes": ["oper_kneewall"],
        "unitMaterials": [
            {
                "kneewall": "solid",
                "transom": "glass",
                "kneewallSolidStyle": knee,
                "transomSolidStyle": transom,
            }
        ],
    }
    if wing:
        w["gableGlass"] = {"glassType": "solid", "solidStyle": wing}
    return json.dumps([w])


MATCH = "same colour as the house"

# Frame colour is always stated, using the measured word ladder (tan -> almond).
assert "pale almond" in build_gpt_instruction(wall_color="tan", wall_data=wall_data())
assert "are white" in build_gpt_instruction(wall_color="white", wall_data=wall_data())

# panel is NOT siding — no house-matching clause, and the prompt stays short.
panel_only = build_gpt_instruction(wall_color="tan", wall_data=wall_data())
assert MATCH not in panel_only, "panel must never be matched to the house"
assert len(panel_only) < 340, len(panel_only)

# Real siding gets the clause, names the material, and carries the brick escape.
for style in ("vinyl", "hardieboard"):
    p = build_gpt_instruction(wall_color="tan", wall_data=wall_data(knee=style))
    assert MATCH in p and style in p, style
    assert "brick" in p, "the brick exception must survive"

# Siding anywhere counts: transom and gable wing, not just the kneewall.
assert MATCH in build_gpt_instruction(wall_data=wall_data(transom="vinyl"))
assert MATCH in build_gpt_instruction(wall_data=wall_data(wing="hardieboard"))

# Missing / unparseable wall_data must not explode or invent siding.
for bad in ("", "not json", "[]", None):
    p = build_gpt_instruction(wall_color="tan", wall_data=bad)
    assert MATCH not in p and "pale almond" in p, repr(bad)

# Screen rooms are a screened porch, not a sunroom.
assert "screened porch" in build_gpt_instruction(wall_system="2_inch")
assert "sunroom" in build_gpt_instruction(wall_system="4_inch")

# Still far short of the 1900-char Kontext instruction that lost the A/B.
longest = build_gpt_instruction(
    wall_color="tan", wall_data=wall_data(knee="vinyl", wing="hardieboard")
)
assert len(longest) < 600, len(longest)

print(f"ok — colour always stated, siding clause only for real siding "
      f"({len(panel_only)}-{len(longest)} chars)")
