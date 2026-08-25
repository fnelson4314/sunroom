"""Self-check for build_gpt_instruction() — the ACTIVE repaint prompt.

Two things it must get right, both of which cost a paid render if wrong:
  - the frame colour is stated (without it the model took colour purely from the
    pixels and repainted a tan composite charcoal);
  - the prompt says NOTHING about siding, for any material.

    It used to tell the model to match the house's siding "unless the house is
    brick". On a real brick job it did the opposite: it pulled the siding to a
    brick colour AND bled that colour onto the gable and transom glass. Asking
    this model to perceive the house's material, judge it, and conditionally
    recolour one region is the failure mode. The clause was removed outright
    (user, 2026-08-23) rather than reworded — the composite already draws the
    siding, and a rep who wants it matched can ask for that on the editor, where
    the model can see the house and the sunroom in one image.

    These asserts exist so nobody reintroduces it. If a siding colour is ever
    added to the configurator, state it here the way the FRAME colour is stated
    — a known value from the config, never something the model has to infer.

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

# The prompt is short and says nothing about siding, whatever the config uses.
panel_only = build_gpt_instruction(wall_color="tan", wall_data=wall_data())
# The bound is not style policing: this prompt is SHORT on purpose. The 1900-char
# Kontext instruction measurably LOST a head-to-head against a ~270-char one on the
# same composite, because a model that follows literally spends attention on the
# constraints instead of the image. Raise this when a clause genuinely earns its
# place (the roof/shingles sentence did, 2026-08-23), but treat a big jump as a
# signal to re-run that comparison rather than as a number to bump.
assert len(panel_only) < 480, len(panel_only)

# No siding wording for ANY material, anywhere in the config — kneewall, transom
# or gable wing. The composite already draws it; the model only has to copy it.
for wd in (
    wall_data(),
    wall_data(knee="vinyl"),
    wall_data(knee="hardieboard"),
    wall_data(transom="vinyl"),
    wall_data(wing="hardieboard"),
):
    p = build_gpt_instruction(wall_color="tan", wall_data=wd)
    assert MATCH not in p, "the house-matching clause must stay gone"
    assert "brick" not in p, "no brick judgement — the model cannot make it"
    assert "siding" not in p, "no siding wording at all"

# Both sentences must stay separated — they ran together once, giving the model
# "...are white.Change ONLY...".
assert "white. Change" in build_gpt_instruction(wall_color="white", wall_data=wall_data())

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

print(f"ok — frame colour always stated, no siding wording at all "
      f"({len(panel_only)}-{len(longest)} chars)")
