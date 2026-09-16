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
from pathlib import Path
import os
import re
import sys

# app/ lives one level up now that this file is in tests/ (or tools/).
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app.prompt_builder import _door_styles, build_gpt_instruction  # noqa: E402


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

# A wall with a door AND a non-door — the shape the threshold exists for, and
# the only shape that draws one. See the all-door case below.
def mixed_wall(door="sliding"):
    return json.dumps([{
        "id": "B",
        "panelTypes": ["door", "fixed_glass"],
        "unitDoorStyles": [door, ""],
        "unitMaterials": [{"kneewall": "glass", "transom": "glass"}] * 2,
    }])


# The style is STATED, from the config, per style.
sliding = build_gpt_instruction(wall_data=mixed_wall())
assert "sliding glass patio door" in sliding
# The hardware wording must match what THIS mode's composite draws. scene.html is
# mode-aware: the leaf frame, kick rail and long vertical bar pull are gated on
# GLASS_STYLE === "kontext", and the live mode is "gpt", which draws a bold
# central stile and a small dark C-SHAPED pull instead. Describing the kontext
# hardware here put a handle in the prompt that is not in the picture (user,
# 2026-08-25).
assert "C-shaped pull" in sliding, "gpt draws a C-shaped pull, not a bar"
assert "central stile" in sliding
# THE THRESHOLD MOVED SIDES ON 2026-09-08, and this assertion moved with it.
# It used to sit in the list below, correctly: the gpt composite drew no
# threshold, so naming one was naming what was not there. It was behind
# `GLASS_STYLE === "kontext"` -- the hand-enumerated mode gate readsPixels()
# exists to prevent -- and `gpt` had simply never been added, so the door the
# product ships had none. It is now drawn in every pixel-reading mode, verified
# with a magenta probe (54px wide, ~112 luma against a 217 cream kneewall), so
# the words may name it. This is the rule working in the intended direction:
# pixels first, words after.
assert "threshold" in sliding, (
    "the composite draws a threshold now; the phrase must say so"
)

# ...AND THE SAME RULE RUNS BACKWARDS (2026-09-13).
# The bar is a DISCRIMINATING cue. On a wall where every bay is a door it
# discriminates nothing, and the bars butt into one unbroken dark line at ground
# level that the model reads as a plinth -- measured on the regenerate of
# fa592874, composite 14-21px at luma ~120 came back 31-40px at luma 61-101, so
# it promoted the track rather than copying it. scene.html now skips it there
# (buildWall's hasNonDoor), and these words have to go with it: naming hardware
# with no pixels, inside "Pay very close attention to the door ... exactly as
# drawn in the composite", is the shape that painted a door onto a bare wall
# eight generations running (eaf356c5).
all_doors = build_gpt_instruction(
    wall_data=json.dumps([{
        "id": "B",
        "panelTypes": ["door", "door"],
        "unitDoorStyles": ["sliding", "sliding"],
        "unitMaterials": [{"kneewall": "glass", "transom": "glass"}] * 2,
    }])
)
assert "sliding glass patio door" in all_doors, "the door itself is still described"
assert "threshold" not in all_doors, (
    "every bay is a door, so the composite draws no threshold — naming one puts "
    "a phantom in the highest-emphasis sentence of the instruction"
)
# The clause is the ONLY thing that goes. The door is still fully described.
assert "C-shaped pull" in all_doors and "central stile" in all_doors

# ── A hinged ENTRY door is described too (2026-09-13) ───────────────────────
# It used to be five words, "a single hinged entry door", because the composite
# drew NOTHING door-specific for it — a tall glass rectangle, which is what the
# model then painted. scene.html now gives it a lever and a threshold, so the
# words may name them. Same direction as the sliding threshold on 2026-09-08:
# pixels first, words after.
entry = build_gpt_instruction(wall_data=mixed_wall(door="entry"))
assert "hinged entry door" in entry
assert "lever handle" in entry, "the composite draws a lever now; say so"
assert "threshold" in entry, "the composite draws a threshold now; say so"
# ...and it is the SHARED clause, so the all-door gate strips it from these too.
entry_all_doors = build_gpt_instruction(
    wall_data=json.dumps([{
        "id": "B",
        "panelTypes": ["door", "door"],
        "unitDoorStyles": ["entry", "entry"],
        "unitMaterials": [{"kneewall": "glass", "transom": "glass"}] * 2,
    }])
)
assert "lever handle" in entry_all_doors, "the lever is drawn regardless"
assert "threshold" not in entry_all_doors, (
    "every bay is a door, so no threshold is drawn — the entry phrase must use "
    "the shared _THRESHOLD_CLAUSE so the gate reaches it"
)
# Affirmative only, like every other entry in the table.
assert " not " not in entry and "n't" not in entry

# The rule lives in TWO languages and they must not drift, exactly like
# RENDER_TIMEOUT. scene.html is the writer; this is the reader.
_scene = (Path(__file__).resolve().parents[1] / "sunroom-3d" / "scene.html").read_text(
    encoding="utf8", errors="replace"
)
assert 'const hasNonDoor = wall.units.some(' in _scene, (
    "scene.html no longer derives hasNonDoor — _threshold_drawn() is now lying "
    "about what the composite draws"
)
assert "readsPixels() && hasNonDoor" in _scene, (
    "scene.html no longer gates the threshold on hasNonDoor"
)
for kontext_only in ("kick rail", "leaf frame", "vertical pull handle"):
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

# Any phrase that mentions a threshold must mention it via the SHARED constant.
# The all-door gate strips the threshold by replacing that exact string, so a
# hand-typed copy works right up until someone edits the constant — and then the
# strip silently stops reaching that style and the phantom is back. Same "two
# writers, one rule" trap as RENDER_TIMEOUT.
from app.prompt_builder import _THRESHOLD_CLAUSE  # noqa: E402

for style, phrase in GPT_DOOR_PHRASES.items():
    if "threshold" in phrase:
        assert _THRESHOLD_CLAUSE in phrase, (
            f"{style} names a threshold in wording the all-door gate cannot "
            f"strip — build it from _THRESHOLD_CLAUSE: {phrase}"
        )

# ── A door WITH a transom (door_t) ──────────────────────────────────────────
# The bug this pins (real render, 2026-08-26): _door_styles collapsed door and
# door_t onto the same style key, so a sliding door under a transom was described
# as "two FULL-HEIGHT glass panels". buildPanel draws that unit's glass stopping
# at its head rail with a transom band above, so the prompt was arguing with the
# picture on the one unit that had both — and the words won. The model ran the
# glass to the top and the transom vanished from a config that had one.
# Mixed wall, for the same reason as `sliding` above: a wall where every bay is
# a door draws no threshold, and this block asserts the threshold wording.
sliding_t = build_gpt_instruction(
    wall_data=json.dumps([{
        "id": "B",
        "panelTypes": ["door_t", "fixed_glass"],
        "unitDoorStyles": ["sliding", ""],
        "unitMaterials": [{"kneewall": "glass", "transom": "glass"}] * 2,
    }])
)
assert "full-height" not in sliding_t, (
    "a door under a transom must never be called full-height — that is the "
    "instruction that deleted one"
)
assert "transom" in sliding_t, "the transom the composite draws must be stated"
assert "sliding glass patio door" in sliding_t
# Same hardware wording as the plain sliding door: the composite draws the same
# stile and pull whether or not there is a transom above.
assert "C-shaped pull" in sliding_t and "central stile" in sliding_t
# ...including the threshold, which the composite now draws in every
# pixel-reading mode. See the note on the plain sliding door above.
assert "threshold" in sliding_t
for kontext_only in ("kick rail", "leaf frame", "vertical pull handle"):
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
# THIS IS A RUNAWAY GUARD, NOT A QUALITY CAP (user, 2026-09-08). The earlier
# number was 780 and treated as a ceiling to defend. The user's call: a longer
# prompt is not a problem if the extra words are needed for a better result.
#
# That is consistent with what the evidence actually says. The A/B that LOST was
# the 1900-char Kontext instruction, which was accumulated PROHIBITIONS from
# arguing with FLUX; the roof-only regression at 774 chars was decorative gutter
# detail. Neither is evidence against a clause that buys discrimination the
# model does not otherwise have. What costs adherence is words that compete with
# the image, not words that resolve it.
#
# So the bound stays only to catch a clause that has genuinely run away, and it
# is deliberately generous. If you raise it, the question to answer is not "is
# this too long" but "does this sentence tell the model something it cannot see,
# that it is currently getting wrong".
longest_with_door = build_gpt_instruction(
    wall_color="tan",
    wall_data=wall_data(knee="vinyl", wing="hardieboard", panel_type="door_t", door="sliding"),
)
assert len(longest_with_door) < 1400, len(longest_with_door)

# ── ROOF ONLY: an open patio cover ───────────────────────────────────────────
# The one style whose subject is NOT an enclosed room. Every other render in
# this pipeline is a walled box and the noun handed to the model has always been
# "sunroom", so an open cover is exactly what it wants to fill in with walls.
roof_only = build_gpt_instruction(
    wall_system="", wall_color="white", wall_data="[]", roof_style="roof_only",
)
# It is a cover, not a sunroom, and it is described as OPEN.
assert "patio cover" in roof_only, roof_only
assert "slim solid posts" in roof_only, roof_only
assert "sunroom" not in roof_only, roof_only

# It must NOT say what stays visible THROUGH the structure. The first version
# did — "the house siding, the patio floor and the yard behind stay fully
# visible in the gap between the posts" — and the model obliged by drawing the
# cover SEE-THROUGH: two sessions came back as the bare photo with a ghost over
# it, the drawn cover at 0.25 and 0.37 of its own contrast against 0.59-0.64 for
# walled jobs through the identical opening and tail (2026-09-05). A model that
# follows literally has one way to keep the posts AND leave the patio floor
# fully visible. Say what the cover HAS; never what must show through it.
for through in ("fully visible", "stay visible", "behind stay", "yard behind"):
    assert through not in roof_only, f"roof-only prompt asks to see through it: {roof_only}"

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
assert "patio cover" not in walled and "slim solid posts" not in walled, walled
print(f"roof only: open patio cover, no phantom wall nouns ({len(roof_only)} chars)")


# ── Solid wing / solid gable on a cover (2026-09-02) ─────────────────────────
# A cover can be sold with the gable end or either side filled in. "It is open
# on every side" is then affirmatively WRONG, and it sits high in a short
# instruction — the same position that got a transom deleted when
# GPT_DOOR_PHRASES["sliding"] promised "two FULL-HEIGHT glass panels" over one.
#
# So the filled cover gets a DIFFERENT sentence, never the open one plus a
# correction. "Open on every side, except the left" is perception + condition +
# negation, the shape this model's adherence degrades on.
ro = lambda **o: build_gpt_instruction(
    wall_system="", wall_color="white", wall_data="", roof_style="roof_only",
    roof_only_opts=o,
)
open_cover = ro()
assert "slim solid posts at the front" in open_cover, open_cover

solid_cases = {
    "gable":      (ro(gableSolid=True),                    "the gable end"),
    "left wing":  (ro(wingLeft=True),                      "the left side"),
    "right wing": (ro(wingRight=True),                     "the right side"),
    "both wings": (ro(wingLeft=True, wingRight=True),      "the left side and the right side"),
    "everything": (ro(gableSolid=True, wingLeft=True, wingRight=True),
                   "the gable end, the left side and the right side"),
}
for label, (p, names) in solid_cases.items():
    # The claim that would delete the panel must be GONE, not qualified: the
    # UNQUALIFIED "with open air between the posts" belongs to the open cover.
    assert "with open air between the posts" not in p, f"{label} still claims the whole cover is open: {p}"
    assert names in p, f"{label} must name what is filled: {p}"
    # Affirmative only, same rule as every other clause here.
    for negation in ("except", "not open", "no longer open", "instead of"):
        assert negation not in p, f"{label} negates: {p}"
    # The filled cover still has to say the posts are SOLID members, the same
    # as the open one. That sentence was rewritten by hand on 2026-09-05 after
    # three straight see-through renders, so it is pinned by shape rather than
    # by its exact words — but it must be in both branches or the filled cover
    # silently loses it.
    assert "slim solid posts" in p, f"{label} drops the solid-post sentence: {p}"
    # Singular panel for one, plural for more. Reads as a mistake otherwise, and
    # this sentence is the one the model is being asked to follow closely.
    n = names.count("the ")
    assert (
        "is filled with a solid panel" if n == 1 else "are filled with solid panels"
    ) in p, f"{label} number disagrees: {p}"
    # Sentences start with a capital. The first version joined clauses with a
    # full stop and left "the gable end..." lowercase mid-instruction.
    for sentence in p.split(". "):
        assert not sentence[:1].islower(), f"{label} lowercase sentence start: {sentence[:40]}"

# ── An OPEN gable end (user, 2026-09-06) ─────────────────────────────────────
# The composite cannot express this one. The gable triangle is filled by the
# white ceiling behind it, framed by the cross beam, the rake boards and the
# centre post — pixel-for-pixel what a solid gable panel with trim looks like —
# so gpt-image-2 painted a solid panel on a config with gableSolid false.
#
# Geometry was tried first: shading the ceiling from luma 228 to 168, well clear
# of the frames at 210, produced the same solid panel a shade darker. It was
# reverted (a real cover's ceiling is white), which makes this one of the few
# places here where wording is the only lever.
open_gable = ro(gable=True)
assert "gable end is an open triangle" in open_gable, open_gable
# It names the SURFACE, and says it RECEDES — a flat panel does not.
assert "white underside of the roof" in open_gable, open_gable
assert "running back to the house" in open_gable, open_gable

# Only when there IS an open gable end. A studio has none, and a solid one is
# already named by the filled list, so neither pays for the clause.
assert "open triangle" not in ro(), ro()
assert "open triangle" not in ro(gable=True, gableSolid=True), ro(gable=True, gableSolid=True)
assert "the gable end is filled with a solid panel" in ro(gable=True, gableSolid=True).lower()

# AFFIRMATIVE. Naming the absence would put the unwanted noun in the highest-
# attention sentence of a short instruction — the shape that painted hinged
# doors over sliding ones (2026-07-12) and deleted a transom (2026-08-26).
for negation in ("not filled", "no panel", "not solid", "not a wall", "unfilled"):
    assert negation not in open_gable, f"open-gable clause negates: {open_gable}"

# And it must not describe what shows THROUGH the cover — that phrasing gave two
# see-through renders on 2026-09-05 and the guard above still forbids it.
for through in ("fully visible", "stay visible", "behind stay", "yard behind"):
    assert through not in open_gable, open_gable

# Still inside the cap. Wings are STUDIO-only in useConfigureState and in
# tasks.py, so "open gable + wings" is unreachable and the real worst case for a
# gable is this clause alone.
assert len(open_gable) < 700, len(open_gable)
print(f"roof only: an open gable end names the roof underside, not the absence "
      f"({len(open_gable)} chars)")

# LENGTH. The worst case is all three filled, and it must clear the same 700 the
# open cover does. CLAUDE.md is explicit that a fourth bump of this cap should
# trigger re-running the short-vs-long A/B rather than another bump — which is
# why the clause is one LIST and not one sentence per panel. The per-panel
# version measured 730 here.
worst = solid_cases["everything"][0]
assert len(worst) < 700, len(worst)
print(f"roof only: solid gable/wings get their own sentence, never a correction "
      f"({len(open_cover)}-{len(worst)} chars)")


assert len(longest) < 700, len(longest)

print(f"ok — frame colour always stated, no siding wording, kneewall clause "
      f"and door clause only when the config has one "
      f"({len(no_knee)}-{len(longest_with_door)} chars)")

# ── A door on a wall the camera cannot see (2026-09-03) ──────────────────────
# The door clause is the highest-emphasis sentence in this instruction. Naming a
# door that has ZERO pixels in the composite is not a risk of a hallucination,
# it is an instruction to produce one: the model is told to look very closely at
# something that is not there, and the only way to comply is to invent it.
#
# Session eaf356c5 is the case. Six units across three walls, five operable
# sliders and one door, and the door is on wall C — which the solved camera
# (x = -6.37, wall C at x = 12.00) sees from behind. Eight generations in a row
# painted a door onto a visible wall. Eight for eight out of a stochastic model
# is the tell: it was obeying, not guessing.
side_door = json.dumps([
    {"id": "A", "panelTypes": ["oper_kneewall", "oper_kneewall"],
     "unitDoorStyles": ["sliding", "sliding"]},
    {"id": "B", "panelTypes": ["oper_kneewall", "oper_kneewall"],
     "unitDoorStyles": ["sliding", "sliding"]},
    {"id": "C", "panelTypes": ["oper_kneewall", "door"],
     "unitDoorStyles": ["sliding", "sliding"]},
])
seen = lambda vis: build_gpt_instruction(
    wall_system="4_inch", wall_color="white", wall_data=side_door,
    roof_style="studio", visible_walls=vis,
)
hidden = seen(["A", "B"])
shown = seen(["A", "B", "C"])

# The door is on C. With C out of frame the word must not appear ANYWHERE —
# not as a hedge, not as a "if you see one", not at all.
assert "door" not in hidden.lower(), f"a hidden door must not be described: {hidden}"
assert "Pay very close attention to the door" not in hidden, hidden
# And with C in frame it is described exactly as before, so this only ever
# subtracts a wall nobody can see.
assert "Pay very close attention to the door" in shown, shown
assert "sliding glass patio door" in shown, shown
assert len(hidden) < len(shown), (len(hidden), len(shown))

# None = an older renderer or a harness that cannot report visibility. It must
# FAIL OPEN and describe every wall, the way this did before: describing a door
# that IS on screen still beats describing none.
assert _door_styles(side_door, None) == ["sliding"], "no visibility info -> describe every wall"
assert _door_styles(side_door, ["A", "B"]) == [], "wall C is out of frame"
assert _door_styles(side_door, []) == [], "nothing visible -> no doors"

# The clause is AFFIRMATIVE-ONLY again. A guard was added here on 2026-09-02 —
# "(which is ONLY UNITS where the glass pane goes all the way to the ground, no
# kneewall. If you don't see something like this, DO NOT RENDER A DOOR)" — and
# it could not work: it only ever appeared when the config HAD a door, so it
# could never suppress the case it was written for, and it put "render a door"
# inside a negation in the most-attended sentence of the instruction. The real
# fault was upstream. Keep it out.
for banned in ("DO NOT", "If you don't see", "ONLY UNITS"):
    assert banned not in shown, f"door clause is affirmative-only, found {banned!r}: {shown}"
print(f"doors: only described when the camera can see the wall they are on "
      f"({len(hidden)} hidden vs {len(shown)} shown)")

# ── Where the door is, not just that it exists (2026-09-03) ──────────────────
# The clause stated the door's STYLE and never its PLACE. Free while the door is
# the obvious unit; not free otherwise. Session 2e71aae7: a 23ft front wall in
# four equal 69in bays, door in bay 1, camera off the far right end. Projected
# into the composite those bays measure 59, 78, 108 and 159px — the door is the
# smallest thing in the frame at 4.6% of the image width. The render kept
# putting it mid-wall, where the units are big.
#
# The renderer reports each visible door's position across the picture (0 = the
# structure's leftmost drawn edge, 1 = its rightmost) and this turns it into one
# short phrase. Buckets rather than a percentage: "at 4% from the left" is a
# number to reason about, "at the far left end" is a place to look.
one_door = json.dumps([
    {"id": "B", "panelTypes": ["door_t", "oper_tk", "oper_tk", "oper_tk"],
     "unitDoorStyles": ["sliding"] * 4},
])
pos = lambda spots: build_gpt_instruction(
    wall_system="4_inch", wall_color="white", wall_data=one_door,
    roof_style="studio", visible_walls=["B"], door_spots=spots,
)
for t, phrase in (
    (0.04, "at the far left end of the sunroom"),   # the real 2e71aae7 value
    (0.19, "at the far left end of the sunroom"),
    (0.30, "left of centre"),
    (0.50, "in the middle of the sunroom"),
    (0.70, "right of centre"),
    (0.95, "at the far right end of the sunroom"),
):
    p = pos([{"wall": "B", "t": t}])
    assert f"It is {phrase}." in p, f"t={t} should read {phrase!r}: {p}"
# Every bucket boundary lands somewhere — no t in [0,1] leaves the door unplaced.
for i in range(0, 101):
    p = pos([{"wall": "B", "t": i / 100}])
    assert "It is " in p, f"t={i/100} produced no position: {p}"

# Two doors: say NOTHING here. Naming two positions in one sentence starts
# competing with the image instead of pointing at it, and the COUNT moved into
# the clause's opening on 2026-09-08 so it can agree with "the 2 doors: each
# is ...". It used to append "There are 2 of them." after a sentence that had
# just said "the door ... it is", which contradicted itself on cff95258 --
# three of that room's four visible bays are doors.
two = pos([{"wall": "B", "t": 0.1}, {"wall": "B", "t": 0.8}])
assert "It is " not in two, two
for placed in ("far left", "far right", "left of centre", "right of centre",
               "in the middle", "leftmost", "rightmost", "panel bay "):
    assert placed not in two, (placed, two)
# ...and the count is carried by the opening instead, where it agrees.
assert "the 2 doors: each is " in two, two

# No positions reported (an older renderer, a harness) -> the clause degrades to
# exactly what it said before. It must never invent a position.
for empty in (None, []):
    p = pos(empty)
    assert "Pay very close attention to the door" in p, p
    assert "It is at the" not in p and "There are" not in p, p

# And the position rides WITH the door clause, so a config with no visible door
# cannot carry a stray position sentence.
no_door = build_gpt_instruction(
    wall_system="4_inch", wall_color="white",
    wall_data=json.dumps([{"id": "B", "panelTypes": ["oper_tk"], "unitDoorStyles": [""]}]),
    roof_style="studio", visible_walls=["B"], door_spots=[{"wall": "B", "t": 0.1}],
)
assert "door" not in no_door.lower(), no_door
assert "It is at the" not in no_door, no_door

# "wide" must stay OUT of the sliding phrases. Every bay on that wall is the
# same 69in, so the word says nothing about the config — and read against the
# picture it points at the biggest bay, which is the near one, which is exactly
# where the wrong renders put the door.
for style in ("sliding", "sliding_t"):
    assert "wide" not in GPT_DOOR_PHRASES[style], f"{style}: {GPT_DOOR_PHRASES[style]}"
print("doors: the clause says WHERE, and 'wide' stays out of the phrase")

def test_roof_sentence_only_when_the_roof_is_in_the_picture():
    """The prompt may only describe what is in the composite.

    819de3bc: a screened porch on a raised deck, camera on the lawn below the
    eave, so the roof is edge on and has no surface in the composite. The
    instruction still ended with its highest-emphasis sentence demanding
    shingles, and the model manufactured a hipped roof to satisfy it, eating the
    solid wing next to it. Same failure as naming a door on a back-facing wall.
    """
    wall_data = json.dumps([{"id": "A", "gableGlass": {"glassType": "solid"}}])
    kw = dict(wall_system="2_inch", wall_color="white", wall_data=wall_data)

    seen = build_gpt_instruction(roof_style="studio", roof_visible=True, **kw)
    assert "shingles" in seen, "a visible roof must still be described"

    hidden = build_gpt_instruction(roof_style="studio", roof_visible=False, **kw)
    assert "shingles" not in hidden
    assert "roof" not in hidden.lower(), (
        "a roof with no pixels must not be named at all -- naming it is what "
        "makes the model draw one"
    )

    # FAILS OPEN. An older renderer, a harness, or an unsolved camera reports
    # nothing, and that must keep today's wording rather than silently stop
    # describing every roof.
    unknown = build_gpt_instruction(roof_style="studio", **kw)
    assert "shingles" in unknown
    assert unknown == build_gpt_instruction(roof_style="studio", roof_visible=None, **kw)
    assert unknown == seen, "None and True must produce byte-identical text"

    # under_existing draws NO new roof at all (buildRoof is skipped), and that
    # needs no camera to know, so it holds even from a harness.
    ue = build_gpt_instruction(roof_style="under_existing", **kw)
    assert "shingles" not in ue

    # The open patio cover keeps its own noun when its roof IS visible -- that
    # is the one style whose roof is the entire product.
    cover = build_gpt_instruction(roof_style="roof_only", roof_visible=True, **kw)
    assert "patio cover roof is done with shingles" in cover


test_roof_sentence_only_when_the_roof_is_in_the_picture()
print("roof: named only when the composite actually shows one")

def test_door_is_identified_by_bay_not_by_region():
    """Which BAY, not roughly where. Session 2e71aae7, re-run 2026-09-08.

    Four identical 69in bays, door in bay 1, every other visible bay an
    `oper_tk` with a transom AND a kneewall. Width says nothing, the top rail
    says nothing, and the raw model output put the door in bay 2 while giving
    bay 1 a kneewall it does not have -- the floor treatment shifted one bay.

    "At the far left end" is satisfied by bay 2, so it could never separate the
    two. Perspective makes the true bay the NARROWEST in the frame while the
    model's prior wants a door at least as wide as a window, so every ambiguity
    resolves one bay inwards. Two facts fix it, and both are KNOWN VALUES: an
    exact ordinal from the renderer, and the floor contrast from the config.
    """
    walls = [
        {"id": "B", "panelTypes": ["door_t", "oper_tk", "oper_tk", "oper_tk"],
         "unitDoorStyles": ["sliding"]},
        {"id": "C", "panelTypes": ["oper_tk", "oper_tk"]},
    ]
    wd = json.dumps(walls)
    kw = dict(wall_system="4_inch", wall_color="white", wall_data=wd,
              roof_style="under_existing", roof_visible=False,
              visible_walls=["B", "C"])
    spot = [{"wall": "B", "t": 0.0408, "index": 1, "bays": 6}]

    txt = build_gpt_instruction(door_spots=spot, **kw)

    # The ORDINAL, exact where a region is not.
    assert "the leftmost of the 6 panel bays" in txt, txt
    # The region stays, because the two agree and reinforce -- but it must not
    # say "sunroom" twice in one sentence.
    assert "at the far left end." in txt
    assert "across the sunroom, at the far left end of the sunroom" not in txt

    # The FLOOR CONTRAST: what the kneewall clause and the door clause never
    # shared. Affirmative in both directions, and it names no absence.
    assert "the door is the only bay whose glass runs all the way down to the floor" in txt
    assert "Every other bay stands on a solid kneewall panel" in txt
    assert "no kneewall" not in txt, "must not put `kneewall` in the door's own negation"

    # Order: style, then which bay. The two bay facts sit together, immediately
    # before the closing sentence, because identifying the bay is the failure.
    i_style = txt.index("sliding glass patio door")
    i_floor = txt.index("Every other bay stands")
    i_rank = txt.index("the leftmost of the 6")
    assert i_style < i_floor < i_rank, (i_style, i_floor, i_rank)

    # A middle door counts from the left and never relies on the total.
    mid = build_gpt_instruction(
        door_spots=[{"wall": "B", "t": 0.5, "index": 3, "bays": 6}], **kw)
    assert "panel bay 3 of the 6 across the sunroom, counting from the left" in mid
    last = build_gpt_instruction(
        door_spots=[{"wall": "B", "t": 0.97, "index": 6, "bays": 6}], **kw)
    assert "the rightmost of the 6 panel bays" in last

    # FAILS OPEN to exactly the old wording when the renderer reports no index
    # (an older renderer, or a harness).
    old = build_gpt_instruction(door_spots=[{"wall": "B", "t": 0.0408}], **kw)
    assert "It is at the far left end of the sunroom." in old
    assert "panel bays" not in old


def test_floor_contrast_is_only_claimed_when_it_is_true():
    """A false claim in the highest-attention sentence is worse than no claim."""
    kw = dict(wall_system="4_inch", wall_color="white", roof_style="under_existing",
              roof_visible=False, visible_walls=["B"])
    spot = [{"wall": "B", "t": 0.04, "index": 1, "bays": 3}]

    # A full-height FIXED pane also reaches the floor, so the door is not the
    # only one and the sentence must not be emitted.
    mixed = json.dumps([{"id": "B", "panelTypes": ["door_t", "oper_tk", "fixed_glass"],
                         "unitDoorStyles": ["sliding"]}])
    txt = build_gpt_instruction(wall_data=mixed, door_spots=spot, **kw)
    assert "runs all the way down to the floor" not in txt
    assert "the leftmost of the 3 panel bays" in txt, "the ordinal is unaffected"

    # No kneewall anywhere: nothing to contrast against.
    none_kn = json.dumps([{"id": "B", "panelTypes": ["door_t", "fixed_glass"],
                           "unitDoorStyles": ["sliding"]}])
    assert "runs all the way down to the floor" not in build_gpt_instruction(
        wall_data=none_kn, door_spots=spot, **kw)

    # Two doors read as plural rather than "the door".
    two = json.dumps([{"id": "B", "panelTypes": ["door_t", "door_t", "oper_tk"],
                       "unitDoorStyles": ["sliding", "sliding"]}])
    t2 = build_gpt_instruction(wall_data=two, door_spots=spot, **kw)
    assert "the 2 doors are the only bays whose glass runs all the way down" in t2

    # A HIDDEN wall cannot make the claim false for the walls on screen, and a
    # hidden wall that breaks it fails CLOSED rather than lying.
    hidden_ok = json.dumps([
        {"id": "B", "panelTypes": ["door_t", "oper_tk"], "unitDoorStyles": ["sliding"]},
        {"id": "A", "panelTypes": ["fixed_glass"]},
    ])
    assert "runs all the way down to the floor" in build_gpt_instruction(
        wall_data=hidden_ok, door_spots=spot, **kw)


test_door_is_identified_by_bay_not_by_region()
print("doors: named by BAY (ordinal + floor contrast), not by a region of the picture")
test_floor_contrast_is_only_claimed_when_it_is_true()
print("doors: the floor contrast is claimed only when it is literally true")

def test_the_bay_grid_is_stated_by_corner_not_by_wall_name():
    """What the model rebuilds wrong is the DIVISION of the wall, not the parts.

    2e71aae7, second round: the ordinal put the door in the right bay, and the
    model then drew that door about two bays wide, swallowed its neighbour and
    started the kneewall a bay late. Six bays and "door leftmost" both still
    held -- only the widths moved, which is why nothing about the door alone
    could reach it. Counts either side of the corner can.
    """
    walls = [
        {"id": "B", "panelTypes": ["door_t", "oper_tk", "oper_tk", "oper_tk"],
         "unitDoorStyles": ["sliding"]},
        {"id": "C", "panelTypes": ["oper_tk", "oper_tk"]},
    ]
    kw = dict(wall_system="4_inch", wall_color="white", wall_data=json.dumps(walls),
              roof_style="under_existing", roof_visible=False, visible_walls=["B", "C"])
    txt = build_gpt_instruction(
        door_spots=[{"wall": "B", "t": 0.04, "index": 1, "bays": 6, "runs": [4, 2]}], **kw)
    assert ("There are 6 panel bays in view: 4 to the left of the outside corner "
            "and 2 to the right of it.") in txt, txt

    # The CORNER, never a wall name: naming a wall hands the model a noun it has
    # to map onto the image, and that is how this project has drawn phantoms.
    for noun in ("front wall", "side wall", "wall B", "left-hand wall"):
        assert noun not in txt, noun

    # Structure before parts: the grid is stated before anything that describes
    # a single element, so the division is settled first.
    assert txt.index("panel bays in view") < txt.index("The frames and posts are")
    assert txt.index("panel bays in view") < txt.index("attention to the door")

    # One visible wall has no corner to split on, so it must not invent one.
    one = build_gpt_instruction(
        door_spots=[{"wall": "B", "t": 0.1, "index": 1, "bays": 4, "runs": [4]}], **kw)
    assert "There are 4 panel bays in view." in one
    assert "outside corner" not in one

    # FAILS OPEN: an older renderer reports no runs and the sentence is skipped
    # rather than guessed at.
    old = build_gpt_instruction(
        door_spots=[{"wall": "B", "t": 0.04, "index": 1, "bays": 6}], **kw)
    assert "panel bays in view" not in old
    assert "the leftmost of the 6 panel bays" in old, "the ordinal is independent"

    # A config with no door pays nothing for the grid sentence.
    no_door = build_gpt_instruction(
        wall_system="4_inch", wall_color="white", roof_style="under_existing",
        wall_data=json.dumps([{"id": "B", "panelTypes": ["oper_tk", "oper_tk"]}]),
        door_spots=[{"wall": "B", "t": 0.04, "index": 1, "bays": 2, "runs": [2]}])
    assert "panel bays in view" not in no_door


test_the_bay_grid_is_stated_by_corner_not_by_wall_name()
print("doors: the bay GRID is stated by the corner, before any single element")

def test_the_door_width_is_stated_with_its_reason():
    """The fact three rounds of prompt work never mentioned.

    Measured on 2e71aae7, composite against raw model output:

        composite bays   58   74  102  140 px
        model's windows  51   56   71   96 px   perspective honoured
        model's door                      137 px   the widest bay's width

    The model reproduced the windows' foreshortening almost exactly, so it never
    failed to see the grid. It overrode the DOOR'S width with a prior about how
    wide a patio door should be. Position, floor contrast and bay counts all say
    nothing about width, which is why none of them moved it.
    """
    walls = [
        {"id": "B", "panelTypes": ["door_t", "oper_tk", "oper_tk", "oper_tk"],
         "unitDoorStyles": ["sliding"]},
        {"id": "C", "panelTypes": ["oper_tk", "oper_tk"]},
    ]
    kw = dict(wall_system="4_inch", wall_color="white", wall_data=json.dumps(walls),
              roof_style="under_existing", roof_visible=False, visible_walls=["B", "C"])
    spot = lambda **kw2: [{"wall": "B", "t": 0.04, "index": 1, "bays": 6,
                           "runs": [4, 2], **kw2}]

    txt = build_gpt_instruction(door_spots=spot(narrowest=True, widthRatio=0.37), **kw)
    assert "It is the narrowest bay in the whole picture" in txt, txt
    assert "about a third as wide as the widest one" in txt
    # THE REASON IS LOAD-BEARING. Without it the model is told something that
    # looks wrong -- a patio door narrower than the windows -- and its prior
    # wins. With a cause the picture agrees with, there is nothing to correct.
    assert "because it is the farthest from the camera" in txt
    assert "Keep it that narrow" in txt

    # Buckets, not the raw figure: "37% of the widest" is a number to reason
    # about, "about a third as wide" is a size to draw.
    assert "37" not in txt and "%" not in txt

    # Each bucket has to be a COMPLETE comparative. "clearly narrower as the
    # widest one" shipped for one build and is not English.
    half = build_gpt_instruction(door_spots=spot(narrowest=True, widthRatio=0.5), **kw)
    assert "about half as wide as the widest one" in half
    mild = build_gpt_instruction(door_spots=spot(narrowest=True, widthRatio=0.7), **kw)
    assert "clearly narrower than the widest one" in mild
    assert "narrower as the widest" not in mild

    # Claimed ONLY when the geometry says so. A door that is not the narrowest,
    # or is within a fifth of the widest, carries no distinguishing fact.
    for bad in (dict(narrowest=False, widthRatio=0.3),
                dict(narrowest=True, widthRatio=0.85),
                dict(narrowest=True, widthRatio=None),
                dict(narrowest=True),
                dict()):
        out = build_gpt_instruction(door_spots=spot(**bad), **kw)
        assert "narrowest bay in the whole picture" not in out, bad
        # ...and the rest of the door clause is untouched either way.
        assert "the leftmost of the 6 panel bays" in out, bad


test_the_door_width_is_stated_with_its_reason()
print("doors: the drawn WIDTH is stated, with the reason that makes it stick")

def test_singular_and_plural_agree_with_the_doors_the_camera_can_see():
    """One room, three doors: the clause must not say "the door ... it is".

    cff95258 is a real session where three of the four VISIBLE bays are doors.
    The clause opened "Pay very close attention to the door: it is ..." and then
    appended "There are 3 of them." -- a singular description contradicted by a
    count two sentences later. The count now lives in the opening, where it can
    agree.
    """
    one = json.dumps([{"id": "B", "panelTypes": ["door_t", "oper_tk"],
                       "unitDoorStyles": ["sliding"]}])
    kw = dict(wall_system="4_inch", wall_color="white", roof_style="under_existing",
              roof_visible=False, visible_walls=["B"])
    t1 = build_gpt_instruction(
        wall_data=one, door_spots=[{"wall": "B", "t": 0.1, "index": 1, "bays": 2, "runs": [2]}], **kw)
    assert "Pay very close attention to the door: it is " in t1
    assert "There are 1 of them" not in t1

    many = json.dumps([{"id": "B", "panelTypes": ["door_t", "door_t", "oper_tk"],
                        "unitDoorStyles": ["sliding", "sliding"]}])
    t3 = build_gpt_instruction(
        wall_data=many,
        door_spots=[{"wall": "B", "t": 0.1, "index": 1, "bays": 3, "runs": [3]},
                    {"wall": "B", "t": 0.5, "index": 2, "bays": 3, "runs": [3]}],
        **kw)
    assert "Pay very close attention to the 2 doors: each is " in t3, t3
    # The self-contradicting trailer is gone, and no position is claimed for a
    # room with several doors -- naming several at once competes with the image.
    assert "of them." not in t3
    assert "the leftmost" not in t3 and "panel bay" not in t3.split("Change ONLY")[0].split("doors:")[1]

    # The COUNT is per door, not per distinct style: two sliding doors are two
    # doors, and reading it off the style list would say one.
    assert "the 2 doors" in t3
    # And the two sentences AGREE. The opening counts door_spots (what the
    # camera sees); the floor contrast counts panel types on visible walls.
    # They are the same set in production, and a mismatch would read as "the 2
    # doors: each is ... so the door is the only bay".
    assert "so the 2 doors are the only bays whose glass" in t3, t3


test_singular_and_plural_agree_with_the_doors_the_camera_can_see()
print("doors: the clause is singular or plural to match what the camera sees")
