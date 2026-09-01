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
import re
import sys

# app/ lives one level up now that this file is in tests/ (or tools/).
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app.prompt_builder import build_gpt_instruction  # noqa: E402


def wall_data(
    knee="panel", transom="panel", wing=None, panel_type="oper_kneewall", door=None
):
    w = {
        "id": "B",
        "panelTypes": [panel_type],
        "unitDoorStyles": [door or ""],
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
# 620: the base prompt plus the kneewall clause (user-requested 2026-08-25,
# ~140 chars, and only on configs that HAVE a kneewall). Bumped from 480 with
# that clause, not because a number was in the way.
assert len(panel_only) < 620, len(panel_only)

# ── The kneewall clause ──────────────────────────────────────────────────────
# Conditional: a config with no kneewall must not pay for it.
no_knee = build_gpt_instruction(
    wall_color="tan", wall_data=wall_data(panel_type="fixed_glass")
)
assert "kneewall" not in no_knee, "no kneewall in the config, no kneewall clause"
assert len(no_knee) < 480, len(no_knee)  # base prompt stays where it was

has_knee = build_gpt_instruction(wall_color="tan", wall_data=wall_data())
assert "kneewall" in has_knee
# It must point at the COMPOSITE, never assert the band is continuous. Saying it
# runs the full length of the base invites the model to carry it across a door -
# a failure this project already had (2026-08-19, a glass door buried in siding),
# which wording failed to fix twice and the drawn jamb trim did fix.
assert "composite" in has_knee
for banned in ("full length", "entire base", "all the way around", "continuous"):
    assert banned not in has_knee, f"must not imply continuity: {banned!r}"
# And no door reasoning: perception + condition + negation is the shape this
# model's adherence degrades on, and it is what killed the siding clause.
assert "door" not in has_knee, "the clause must not make the model think about doors"

# Every kneewall panel type earns it; a plain glass or door-only wall does not.
for pt in ("fixed_kneewall", "fixed_tk", "oper_kneewall", "oper_tk"):
    assert "kneewall" in build_gpt_instruction(wall_data=wall_data(panel_type=pt)), pt
for pt in ("fixed_glass", "fixed_transom", "door", "door_t"):
    assert "kneewall" not in build_gpt_instruction(wall_data=wall_data(panel_type=pt)), pt

# ── The door clause ─────────────────────────────────────────────────────────
# Conditional, same as the kneewall clause.
for pt in ("fixed_glass", "fixed_tk", "oper_kneewall"):
    assert "the door" not in build_gpt_instruction(wall_data=wall_data(panel_type=pt)), pt

# The style is STATED, from the config, per style.
sliding = build_gpt_instruction(wall_data=wall_data(panel_type="door", door="sliding"))
assert "sliding glass patio door" in sliding
# The hardware wording must match what THIS mode's composite draws. scene.html is
# mode-aware: the leaf frame, kick rail, threshold and long vertical bar pull are
# all gated on GLASS_STYLE === "kontext", and the live mode is "gpt", which draws
# a bold central stile and a small dark C-SHAPED pull instead. Describing the
# kontext hardware here put a handle in the prompt that is not in the picture
# (user, 2026-08-25).
assert "C-shaped pull" in sliding, "gpt draws a C-shaped pull, not a bar"
assert "central stile" in sliding
for kontext_only in ("kick rail", "threshold", "leaf frame", "vertical pull handle"):
    assert kontext_only not in sliding, f"kontext-only hardware in a gpt prompt: {kontext_only}"

# The kontext table must NOT be dragged along: it describes the kontext
# composite, which really does get a leaf frame and a long vertical bar pull.
from app.prompt_builder import DOOR_STYLE_EMPHASIS, GPT_DOOR_PHRASES  # noqa: E402

assert "vertical pull handle" in DOOR_STYLE_EMPHASIS["sliding"], (
    "kontext wording changed — it describes a different composite"
)
assert GPT_DOOR_PHRASES["sliding"] != DOOR_STYLE_EMPHASIS["sliding"]
# The gpt table is keyed more finely than the kontext one — it distinguishes a
# door WITH a transom ("<style>_t"), which the kontext table has no need to do
# because its instruction names the transom itself. So the invariant is coverage,
# not equality: every style kontext knows must have gpt wording.
assert set(DOOR_STYLE_EMPHASIS) <= set(GPT_DOOR_PHRASES), (
    "a door style the kontext path covers has no gpt wording: "
    f"{set(DOOR_STYLE_EMPHASIS) - set(GPT_DOOR_PHRASES)}"
)
assert "french double doors" in build_gpt_instruction(
    wall_data=wall_data(panel_type="door_t", door="french")
)
assert "hinged entry door" in build_gpt_instruction(
    wall_data=wall_data(panel_type="door", door="entry")
)

# AFFIRMATIVE ONLY. DOOR_STYLE_DESCRIPTIONS' sliding entry ends "not a hinged
# entry door"; including that negation once DOUBLED the "hinged entry door" noun
# and the model painted hinged doors (2026-07-12). A sliding door must never put
# that noun in the prompt at all.
assert "not a hinged" not in sliding, "no negations in the door clause"
assert "hinged" not in sliding, "a sliding door must not mention hinged doors"
for style, phrase in GPT_DOOR_PHRASES.items():
    assert " not " not in phrase and "n't" not in phrase, f"negation in {style}: {phrase}"

# ── A door WITH a transom (door_t) ──────────────────────────────────────────
# The bug this pins (real render, 2026-08-26): _door_styles collapsed door and
# door_t onto the same style key, so a sliding door under a transom was described
# as "two FULL-HEIGHT glass panels". buildPanel draws that unit's glass stopping
# at its head rail with a transom band above, so the prompt was arguing with the
# picture on the one unit that had both — and the words won. The model ran the
# glass to the top and the transom vanished from a config that had one.
sliding_t = build_gpt_instruction(wall_data=wall_data(panel_type="door_t", door="sliding"))
assert "full-height" not in sliding_t, (
    "a door under a transom must never be called full-height — that is the "
    "instruction that deleted one"
)
assert "transom" in sliding_t, "the transom the composite draws must be stated"
assert "sliding glass patio door" in sliding_t
# Same hardware wording as the plain sliding door: the composite draws the same
# stile and pull whether or not there is a transom above.
assert "C-shaped pull" in sliding_t and "central stile" in sliding_t
for kontext_only in ("kick rail", "threshold", "leaf frame", "vertical pull handle"):
    assert kontext_only not in sliding_t, kontext_only
assert "hinged" not in sliding_t, "a sliding door must not mention hinged doors"

# A door WITHOUT a transom keeps saying full-height — that is correct there, and
# losing it would invite a transom onto a unit that has none.
assert "full-height" in sliding, "a plain sliding door is full-height glass"

# Styles with no _t variant fall back to their own wording rather than dropping
# the door clause entirely. Their phrases make no claim about panel height, so
# there is nothing for a transom to contradict.
for style, noun in (
    ("french", "french double doors"),
    ("entry", "hinged entry door"),
    ("storm", "storm door"),
):
    p_t = build_gpt_instruction(wall_data=wall_data(panel_type="door_t", door=style))
    assert noun in p_t, f"{style} door_t lost its door clause"
    assert "full-height" not in p_t, style

# A door with no style recorded still gets the default the renderer draws.
assert "sliding glass patio door" in build_gpt_instruction(
    wall_data=wall_data(panel_type="door")
), "an unset door style must fall back to sliding, like the renderer"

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

# Sentences must never run together — they did once, giving the model
# "...are white.Change ONLY...". Asserted as the CLASS rather than one adjacency:
# the original checked "white. Change" literally, which broke the moment a clause
# was inserted between those two sentences even though the spacing was fine.
for wd in (wall_data(), wall_data(panel_type="fixed_glass"), wall_data(knee="vinyl")):
    for colour in ("white", "tan", "bronze"):
        p_ = build_gpt_instruction(wall_color=colour, wall_data=wd)
        run_on = re.search(r"[.:][A-Za-z]", p_)
        assert not run_on, f"sentences ran together: {p_[max(0, run_on.start() - 30):run_on.start() + 30]!r}"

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
# 780: base + kneewall clause + the longest door clause (sliding, ~150 chars).
# Two clauses were added on 2026-08-25 and this is now the third bump. Treat a
# further one as a signal to re-run the short-vs-long comparison rather than as a
# number to raise: length is not free on this model, it is just cheaper than the
# config coming out wrong.
longest_with_door = build_gpt_instruction(
    wall_color="tan",
    wall_data=wall_data(knee="vinyl", wing="hardieboard", panel_type="door_t", door="sliding"),
)
assert len(longest_with_door) < 780, len(longest_with_door)

# ── ROOF ONLY: an open patio cover ───────────────────────────────────────────
# The one style whose subject is NOT an enclosed room. Every other render in
# this pipeline is a walled box and the noun handed to the model has always been
# "sunroom", so an open cover is exactly what it wants to fill in with walls.
roof_only = build_gpt_instruction(
    wall_system="", wall_color="white", wall_data="[]", roof_style="roof_only",
)
# It is a cover, not a sunroom, and it is described as OPEN.
assert "patio cover" in roof_only, roof_only
assert "open on every side" in roof_only, roof_only
assert "sunroom" not in roof_only, roof_only

# No PHANTOM NOUNS. The shared opening says "wall design" and "panel layout";
# a cover has neither, and naming a thing this model cannot see is how it gets
# talked into drawing one (hinged doors 2026-07-12, brick-coloured gable glass
# 2026-08-23).
for phantom in ("wall design", "panel layout", "glass", "kneewall", "transom"):
    assert phantom not in roof_only, f"roof-only prompt names {phantom!r}: {roof_only}"

# AFFIRMATIVE ONLY, like every other clause here: it says what IS there, never
# "no walls" / "not enclosed". The model latches onto the noun, not the negation.
for negation in ("no walls", "without walls", "not enclosed", "no glass"):
    assert negation not in roof_only, f"roof-only prompt negates: {roof_only}"

# Still short. It has no kneewall or door clause (wall_data is empty), so it
# costs no more than a walled job with both.
assert len(roof_only) < 700, len(roof_only)

# The walled prompt is UNTOUCHED by all of this — that wording is what the
# measured short-vs-long A/B shipped with.
walled = build_gpt_instruction(
    wall_system="4_inch", wall_color="white", wall_data="[]", roof_style="studio",
)
assert "wall design" in walled and "panel layout" in walled, walled
assert "patio cover" not in walled and "open on every side" not in walled, walled
print(f"roof only: open patio cover, no phantom wall nouns ({len(roof_only)} chars)")

assert len(longest) < 700, len(longest)

print(f"ok — frame colour always stated, no siding wording, kneewall clause "
      f"and door clause only when the config has one "
      f"({len(no_knee)}-{len(longest_with_door)} chars)")
