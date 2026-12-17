"""Self-check for build_gpt_instruction() — the ACTIVE repaint prompt.

Two things it must get right, both of which cost a paid render if wrong:
  - the frame colour is stated (without it the model took colour purely from the
    pixels and repainted a tan composite charcoal);
  - no clause reaches for the HOUSE's siding, for any material. (Naming OUR
    OWN material for a region the composite draws is a different thing and is
    deliberate -- see _wing_phrase and _solid_kneewall_phrase.)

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
from app.prompt_builder import (  # noqa: E402
    _all_kneewalls_glass,
    _door_phrases,
    _door_styles,
    build_gpt_instruction,
)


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


def walls_json(walls, kneewall="solid"):
    """json.dumps for a wall list, filling in the unitMaterials the app always
    sends.

    A REAL payload always carries them (useConfigureState stamps them onto every
    unit), and server.js resolves a missing one to GLASS -- so a fixture that
    omitted them was describing a wall the renderer draws with glass kneewalls.
    The prompt used to read the panel TYPE alone and call every one of them
    solid, which is exactly the bug these tests now pin (a0729f07, 2026-09-18).
    """
    for w in walls:
        w.setdefault(
            "unitMaterials",
            [{"kneewall": kneewall, "transom": "glass"} for _ in w.get("panelTypes", [])],
        )
    return json.dumps(walls)


MATCH = "same colour as the house"

# Frame colour is always stated, using the measured word ladder (tan -> warm off-white).
assert "warm off-white" in build_gpt_instruction(wall_color="tan", wall_data=wall_data())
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
# 690: +70 for the roof-overhang sentence (user, 2026-11-05, cb14c8bc).
assert len(panel_only) < 690, len(panel_only)

# ── The kneewall clause ──────────────────────────────────────────────────────
# Conditional: a config with no kneewall must not pay for it.
no_knee = build_gpt_instruction(
    wall_color="tan", wall_data=wall_data(panel_type="fixed_glass")
)
assert "kneewall" not in no_knee, "no kneewall in the config, no kneewall clause"
assert len(no_knee) < 550, len(no_knee)  # base prompt + the 70-char overhang sentence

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
# Since 2026-10-20 it draws a round knob and deadbolt, not a lever.
assert "round knob" in entry and "deadbolt" in entry, "say what the composite draws"
assert "lever" not in entry, "an entry door has no lever any more"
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
assert "round knob" in entry_all_doors, "the knob is drawn regardless"

# ── A FRENCH door is two entry doors (2026-10-26) ───────────────────────────
french = build_gpt_instruction(wall_data=mixed_wall(door="french"))
assert "french double doors" in french and "round knob" in french and "deadbolt" in french
assert "threshold" in french, "the composite draws one under the french door too"
assert "pull" not in french, "the old centre bar pull is gone from the composite"
french_all = build_gpt_instruction(
    wall_data=json.dumps([{
        "id": "B",
        "panelTypes": ["door", "door"],
        "unitDoorStyles": ["french", "french"],
        "unitMaterials": [{"kneewall": "glass", "transom": "glass"}] * 2,
    }])
)
assert "threshold" not in french_all, "the all-door gate reaches the french phrase"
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

# NOTHING may reach for the HOUSE's siding, for any material anywhere in the
# config. That is the brick bug and it stays deleted: it asked the model to
# perceive, judge, then recolour a region it cannot segment, and it pulled the
# gable and transom glass along with it.
#
# Naming OUR OWN material for a region the composite draws is a different
# thing and is now deliberate — _wing_phrase for the accent panel, and
# _solid_kneewall_phrase for the band — so this no longer bans the word
# "siding" outright. What it bans is the house.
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
    assert "house's" not in p, "nothing may derive a colour from the house"

# A PANEL kneewall earns no material sentence: it is the system's own
# always-white aluminium, it has no courses to describe, and describing it was
# how the deleted clause pulled it towards the house.
assert "They are " not in build_gpt_instruction(
    wall_color="tan", wall_data=wall_data(knee="panel")
), "a panel kneewall must earn no material sentence at all"

# A VINYL or HARDIEBOARD one does. The band is drawn with real lap courses and
# said nothing about them — geometry only ("keep the sections exactly the
# height and position they are drawn") — which is the wing clause's situation
# before 2026-09-17, and the wing came back flat on a correctly drawn
# composite. The courses are the weaker of the two signals: the band is seen
# at a grazing angle, and CLAUDE.md records it measuring DEAD FLAT.
for style, words in (
    ("vinyl", "white vinyl lap siding"),
    ("hardieboard", "hardieboard lap siding"),
):
    p = build_gpt_instruction(wall_color="tan", wall_data=wall_data(knee=style))
    assert words in p, f"{style} kneewall is unnamed: {p}"

# MIXED falls back to silence, the same answer _wing_phrase gives: naming one
# of them needs a wall NAME, and this builder never hands the model one.
mixed_knee = json.dumps([
    {
        "id": "B",
        "panelTypes": ["oper_kneewall", "oper_kneewall"],
        "unitDoorStyles": ["", ""],
        "unitMaterials": [
            {"kneewall": "solid", "kneewallSolidStyle": "vinyl"},
            {"kneewall": "solid", "kneewallSolidStyle": "hardieboard"},
        ],
    }
])
assert "lap siding" not in build_gpt_instruction(wall_data=mixed_knee), mixed_knee

# ...and it is VISIBLE-scoped like every other claim here. A vinyl band on a
# wall the camera cannot see has no pixels, and naming what has no pixels is
# how this project painted a door onto a bare wall eight times running.
two_walls = json.dumps([
    {
        "id": "B",
        "panelTypes": ["oper_kneewall"],
        "unitDoorStyles": [""],
        "unitMaterials": [{"kneewall": "solid", "kneewallSolidStyle": "panel"}],
    },
    {
        "id": "C",
        "panelTypes": ["oper_kneewall"],
        "unitDoorStyles": [""],
        "unitMaterials": [{"kneewall": "solid", "kneewallSolidStyle": "vinyl"}],
    },
])
assert "lap siding" not in build_gpt_instruction(
    wall_data=two_walls, visible_walls=["B"]
), "a hidden wall's vinyl band must not be described"
assert "white vinyl lap siding" in build_gpt_instruction(
    wall_data=two_walls, visible_walls=["C"]
), "the visible wall's band must be"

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
    assert MATCH not in p and "warm off-white" in p, repr(bad)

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

# ── THE POST COUNT (user, 2026-10-07, session e4f77f4d) ────────────────────
# A 12x12 gable cover with six posts in view came back with four, one per
# corner, and the centre post cut down to a king-post stub above the beam. The
# raw model output shows it, so it is the model's prior, not the re-lock. The
# renderer now reports the posts the camera SEES and the instruction states the
# number, the same way the door width was finally held (2026-09-08).
seen = lambda **o: build_gpt_instruction(
    wall_system="", wall_color="white", wall_data="", roof_style="roof_only",
    roof_only_opts={"gable": True, **o},
    cover_posts={"inView": 6, "centreInView": True},
)
g6 = seen()
assert "6 slim solid posts" in g6, g6
# The centre post is the one the model shortened, so it says ground to PEAK.
assert "runs from the ground straight up to the peak" in g6, g6
# A solid gable has no king post above the beam: never claim it reaches the peak.
gs = seen(gableSolid=True)
assert "directly under the peak" in gs and "straight up to the peak" not in gs, gs
# A gable's posts stand along its SIDES, never "at the front" -- with or without
# a count. That phrase was the only post fact the e4f77f4d prompt carried.
assert "at the front" not in g6 and "at the front" not in ro(gable=True), ro(gable=True)
# Centre post HIDDEN (behind another post, or out of frame): no sentence about
# it, because naming what has no pixels is an instruction to paint it.
hid = build_gpt_instruction(
    wall_system="", wall_color="white", wall_data="", roof_style="roof_only",
    roof_only_opts={"gable": True}, cover_posts={"inView": 5, "centreInView": False},
)
assert "5 slim solid posts" in hid and "under the peak" not in hid and "the peak" not in hid.split("posts")[1].split("Make sure")[0], hid
# A studio gets the count and nothing about a centre post.
st = build_gpt_instruction(
    wall_system="", wall_color="white", wall_data="", roof_style="roof_only",
    roof_only_opts={}, cover_posts={"inView": 4, "centreInView": False},
)
assert "4 slim solid posts" in st and "peak" not in st, st
# FAILS OPEN: no report, a zero, or junk keeps the uncounted wording.
for bad in (None, {}, {"inView": 0}, {"inView": "6"}, {"inView": True}):
    t = build_gpt_instruction(
        wall_system="", wall_color="white", wall_data="", roof_style="roof_only",
        roof_only_opts={}, cover_posts=bad,
    )
    assert t == open_cover, (bad, t)
# The cap. 700 is the uncounted roof-only ceiling below; the count adds ~100
# chars on the worst case, and CLAUDE.md's rule is that the cap guards against
# RUNAWAY prose, not a clause that states a fact the model is measurably getting
# wrong (user, 2026-09-08). 850 is that guard for the counted prompt.
worst_counted = seen(gableSolid=True, wingLeft=True, wingRight=True)
assert len(g6) < 850 and len(worst_counted) < 850, (len(g6), len(worst_counted))
print(f"roof only: the post count is stated, the centre post runs to the peak "
      f"({len(g6)} chars)")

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
side_door = walls_json([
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
one_door = walls_json([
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
    wall_data=walls_json([{"id": "B", "panelTypes": ["oper_tk"], "unitDoorStyles": [""]}]),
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
    # Shingles only as the EDGE showing along the eave (user, 2026-11-16);
    # never the shingle-surface sentence that invented a roof on 819de3bc.
    assert "done with shingles" not in hidden
    assert "shingles" not in hidden.split(" Make the top edge")[0]
    # Only its EDGE may be named (user, 2026-11-16, 0c065d7a: the overhang
    # vanished with the sentence). Never a roof SURFACE: naming one with no
    # pixels is what makes the model draw one.
    rest = hidden.split(" Make the top edge a real, finished roof eave")[0]
    assert rest != hidden, hidden
    assert "roof" not in rest.lower(), (
        "a roof with no pixels must not be named beyond its edge -- naming it "
        "is what makes the model draw one"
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
    wd = walls_json(walls)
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


CONTRAST = "Every other bay stands on a solid kneewall panel"


def test_floor_contrast_is_only_claimed_when_it_is_true():
    """A false claim in the highest-attention sentence is worse than no claim."""
    kw = dict(wall_system="4_inch", wall_color="white", roof_style="under_existing",
              roof_visible=False, visible_walls=["B"])
    spot = [{"wall": "B", "t": 0.04, "index": 1, "bays": 3}]

    # A full-height FIXED pane also reaches the floor, so the door is not the
    # only one and the sentence must not be emitted.
    mixed = walls_json([{"id": "B", "panelTypes": ["door_t", "oper_tk", "fixed_glass"],
                         "unitDoorStyles": ["sliding"]}])
    txt = build_gpt_instruction(wall_data=mixed, door_spots=spot, **kw)
    assert CONTRAST not in txt
    assert "runs all the way down to the floor" not in txt
    assert "the leftmost of the 3 panel bays" in txt, "the ordinal is unaffected"

    # No kneewall anywhere: nothing to contrast the door AGAINST, so the
    # contrast sentence stays out. The room still says its glass reaches the
    # floor -- a different claim, about every bay rather than about the one
    # that is a door, and it is tested on its own below.
    none_kn = walls_json([{"id": "B", "panelTypes": ["door_t", "fixed_glass"],
                           "unitDoorStyles": ["sliding"]}])
    assert CONTRAST not in build_gpt_instruction(
        wall_data=none_kn, door_spots=spot, **kw)

    # Two doors read as plural rather than "the door".
    two = walls_json([{"id": "B", "panelTypes": ["door_t", "door_t", "oper_tk"],
                       "unitDoorStyles": ["sliding", "sliding"]}])
    t2 = build_gpt_instruction(wall_data=two, door_spots=spot, **kw)
    assert "the 2 doors are the only bays whose glass runs all the way down" in t2

    # A HIDDEN wall cannot make the claim false for the walls on screen, and a
    # hidden wall that breaks it fails CLOSED rather than lying.
    hidden_ok = walls_json([
        {"id": "B", "panelTypes": ["door_t", "oper_tk"], "unitDoorStyles": ["sliding"]},
        {"id": "A", "panelTypes": ["fixed_glass"]},
    ])
    assert "runs all the way down to the floor" in build_gpt_instruction(
        wall_data=hidden_ok, door_spots=spot, **kw)


test_door_is_identified_by_bay_not_by_region()
print("doors: named by BAY (ordinal + floor contrast), not by a region of the picture")
test_floor_contrast_is_only_claimed_when_it_is_true()
print("doors: the floor contrast is claimed only when it is literally true")

def test_a_glass_kneewall_is_never_called_solid():
    """Session a0729f07 (user, 2026-09-18). The panel TYPE is not the material.

    Every kneewall in that room is GLASS. The instruction said both of these:

      "Pay very close attention to where there is kneewall: keep the solid
       kneewall sections exactly the height and position they are drawn"
      "Every other bay stands on a solid kneewall panel, so the 3 doors are the
       only bays whose glass runs all the way down to the floor."

    -- about sections that are not drawn anywhere. The model obliged: it gave
    the one visible operable window a solid kneewall and invented one under a
    door as well. Two readers of the config tested `panelTypes` against
    KNEEWALL_PANEL_TYPES, which only says a kneewall SECTION exists;
    `unitMaterials[i].kneewall` is what says whether it is glass or solid, and
    server.js resolves a missing one to GLASS.

    Both clauses go through _visible_bays now, so they cannot disagree.
    """
    kw = dict(wall_system="4_inch", wall_color="bronze", roof_style="under_existing",
              roof_visible=False, visible_walls=["B", "C"])
    bays = ["door_t", "oper_tk", "door_t", "door_t"]
    spots = [{"wall": "B", "t": 0.05, "index": 1, "bays": 4, "runs": [1, 3],
              "narrowest": True, "widthRatio": 0.5},
             {"wall": "C", "t": 0.6, "index": 3, "bays": 4},
             {"wall": "C", "t": 0.9, "index": 4, "bays": 4}]
    wall = lambda kn: walls_json(
        [{"id": "B", "panelTypes": bays,
          "unitDoorStyles": ["sliding", "", "sliding", "sliding"]}], kneewall=kn)

    glass = build_gpt_instruction(wall_data=wall("glass"), door_spots=spots, **kw)
    assert "kneewall" not in glass, glass
    assert CONTRAST not in glass
    # The rest of the instruction is untouched -- this drops two claims, it does
    # not disable the door clause.
    assert "sliding glass patio door" in glass
    assert "There are 4 panel bays in view" in glass

    # The SAME config with solid kneewalls still earns both, or the fix would
    # just be "never mention kneewalls".
    solid = build_gpt_instruction(wall_data=wall("solid"), door_spots=spots, **kw)
    assert "keep the solid kneewall sections" in solid
    assert "the 3 doors are the only bays whose glass runs all the way down" in solid

    # MULTI-DOOR: "It is the narrowest bay" follows "the 3 doors are ...", so
    # the pronoun has no referent and the only available reading is that all
    # three should be that narrow. Withheld, exactly as the position phrase is.
    assert "It is the narrowest bay" not in solid, solid
    assert "It is the narrowest bay" not in glass
    one = build_gpt_instruction(
        wall_data=walls_json([{"id": "B", "panelTypes": ["door_t", "oper_tk"],
                               "unitDoorStyles": ["sliding", ""]}]),
        door_spots=[{"wall": "B", "t": 0.05, "index": 1, "bays": 2,
                     "narrowest": True, "widthRatio": 0.4}], **kw)
    assert "It is the narrowest bay" in one, "one door still gets the width fact"

    # A kneewall on a HIDDEN wall is not in the picture, so it is not described.
    hidden = walls_json([
        {"id": "B", "panelTypes": ["door_t", "fixed_glass"], "unitDoorStyles": ["sliding", ""]},
        {"id": "A", "panelTypes": ["oper_tk"]},
    ])
    assert "kneewall" not in build_gpt_instruction(
        wall_data=hidden, door_spots=[spots[0]],
        **{**kw, "visible_walls": ["B"]})



def _glass_low(txt):
    """The glass-kneewall sentence in either form: the measured 47dc11d9 one,
    or the one-pane wording sliding windows get since e940d1c9."""
    return bool(re.search(r"The low panel at the bottom of (every|each) (bay|window) is glass", txt))


def test_a_glass_kneewall_is_named_rather_than_left_unsaid():
    """Session 47dc11d9 (user, 2026-09-19). Silence is not neutral.

    Four operable bays, every kneewall GLASS, and the a0729f07 fix above did
    its job: the instruction said nothing at all about kneewalls. Checked
    against the stored debug triple, the composite drew them correctly as glass
    over a rail, and the RAW model output came back with a solid white skirt
    across all four bays.

    So the model is not missing the pixels, it is overriding them with its own
    prior about what sits at the base of a sunroom -- the door-width and
    wing-panel pattern exactly, and the fix is the same one both of those got:
    state the fact the config knows, affirmatively, and the prior has nothing
    left to correct.
    """
    kw = dict(wall_system="4_inch", wall_color="white", roof_style="studio",
              roof_visible=True, visible_walls=["B", "C"])
    glassy = walls_json(
        [{"id": "B", "panelTypes": ["oper_kneewall", "oper_kneewall"],
          "unitDoorStyles": ["", ""]},
         {"id": "C", "panelTypes": ["oper_kneewall", "oper_kneewall"],
          "unitDoorStyles": ["", ""]}], kneewall="glass")
    txt = build_gpt_instruction(wall_data=glassy, **kw)
    assert _glass_low(txt), txt
    # AFFIRMATIVE. It may not reach for the thing it is trying to prevent: the
    # noun in the sentence is the noun the model draws (hinged doors, 2026-07).
    assert "solid" not in txt and "skirt" not in txt, txt
    # And it is still SHORT. The long variant lost a measured A/B.
    assert len(txt) < 1400, len(txt)

    # The SOLID config keeps its own clause and never gets this one, or the two
    # would be claiming opposite things about the same band.
    solid = build_gpt_instruction(wall_data=walls_json(
        [{"id": "B", "panelTypes": ["oper_kneewall", "oper_kneewall"],
          "unitDoorStyles": ["", ""]}], kneewall="solid"), **kw)
    assert "keep the solid kneewall sections" in solid
    assert not _glass_low(solid), solid

    # A DOOR BAY HAS NO KNEEWALL SECTION, so "every bay" would be a false claim
    # about the doorway. It says "every window" instead -- and never "glass
    # runs to the floor", which deleted every kneewall rail on 069494ca.
    mixed = build_gpt_instruction(wall_data=walls_json(
        [{"id": "B", "panelTypes": ["door", "oper_kneewall"],
          "unitDoorStyles": ["sliding", ""]}], kneewall="glass"), **kw)
    assert "The low panel at the bottom of every bay" not in mixed, mixed
    assert _glass_low(mixed), mixed
    assert "all the way down to the floor in every bay" not in mixed, mixed

    # VISIBLE WALLS ONLY, like everything else in this builder. The real
    # session's only door is on wall A, which the camera cannot see -- that is
    # why its visible bays are all glass-kneewalled and it earns the sentence.
    real = [{"id": "A", "panelTypes": ["door"], "unitDoorStyles": ["sliding"]},
            {"id": "B", "panelTypes": ["oper_kneewall", "oper_kneewall"],
             "unitDoorStyles": ["", ""]},
            {"id": "C", "panelTypes": ["oper_kneewall", "oper_kneewall"],
             "unitDoorStyles": ["", ""]}]
    seen = build_gpt_instruction(wall_data=walls_json(real, kneewall="glass"), **kw)
    assert _glass_low(seen), seen
    all_walls = build_gpt_instruction(
        wall_data=walls_json(real, kneewall="glass"),
        **{**kw, "visible_walls": None})
    assert _glass_low(all_walls), all_walls

    # 069494ca itself (2026-10-26): glass-kneewall operables with a french
    # door in view. The instruction said the glass ran to the floor in every
    # bay and the model erased all six kneewalls.
    french = build_gpt_instruction(wall_data=walls_json(
        [{"id": "B", "panelTypes": ["oper_tk"] * 4,
          "unitDoorStyles": ["french", "sliding", "entry", "sliding"]},
         {"id": "C", "panelTypes": ["door_t", "oper_tk"],
          "unitDoorStyles": ["french", "sliding"]}], kneewall="glass"),
        **{**kw, "roof_style": "gable"})
    assert _glass_low(french), french
    assert "down to the floor in every bay" not in french, french

    # The helper's own contract, because the if/else above hides half of it:
    # a MIXED band never reaches the else branch at all (_has_solid_kneewall is
    # already true), so nothing else here can tell the material test from a
    # test that only asks whether the section exists.
    mixed_band = json.dumps([{"id": "B", "panelTypes": ["oper_kneewall", "oper_kneewall"],
                              "unitDoorStyles": ["", ""],
                              "unitMaterials": [{"kneewall": "solid", "transom": "glass"},
                                                {"kneewall": "glass", "transom": "glass"}]}])
    assert not _all_kneewalls_glass(mixed_band, ["B"]), "one solid bay is not all glass"

    # A room with no kneewall anywhere gets the GENERAL sentence instead --
    # see the next test. There is no "low panel" in a fixed_glass bay, so this
    # wording would be a false claim about a region that is not drawn.
    none = build_gpt_instruction(wall_data=walls_json(
        [{"id": "B", "panelTypes": ["fixed_glass"], "unitDoorStyles": [""]}]), **kw)
    assert "The low panel at the bottom of every bay" not in none, none


test_a_glass_kneewall_is_named_rather_than_left_unsaid()
print("kneewall: a GLASS kneewall is stated, not left for the model to guess")


FLOOR = "runs all the way down to the floor in every bay"
ONEPIECE = "one piece from the floor all the way up to the top of the wall"
def reaches(t):  # either floor sentence (the second when no transom is in view)
    return FLOOR in t or ONEPIECE in t



def test_a_room_with_no_kneewall_says_its_glass_reaches_the_floor():
    """The 47dc11d9 lesson, one step more general (2026-09-19).

    That fix only reaches bays that own a kneewall SECTION, so it is silent on
    the rooms with no kneewall at all -- a wall of fixed_glass, a wall of
    fixed_transom, or any glass-kneewall room that also has a door in view,
    which is the commonest shape there is. Those said nothing whatsoever about
    their base.

    Silence is not neutral: the prior that beat correctly-drawn glass
    kneewalls on 47dc11d9 is "a sunroom has a solid band at its base", and a
    room with no kneewall meets it with even less in the picture arguing back
    -- there is not even a rail whose material could be read the right way.

    The sentence says nothing about a "low panel", so unlike the one above it
    is true of a doorway too.
    """
    kw = dict(wall_system="4_inch", wall_color="white", roof_style="studio",
              roof_visible=True, visible_walls=["B"])
    for types in (["fixed_glass", "fixed_glass"],
                  ["fixed_transom", "fixed_transom"],
                  ["door", "fixed_glass"]):
        txt = build_gpt_instruction(
            wall_data=walls_json([{"id": "B", "panelTypes": types,
                                   "unitDoorStyles": ["sliding"] * len(types)}]), **kw)
        # With a transom in view: the floor sentence. Without one: one piece
        # floor to wall top (user, 2026-11-05, cb14c8bc: a transom row appeared
        # over a studio front wall of full-height doors).
        if types[0] == "fixed_transom":
            assert f"The glass {FLOOR}" in txt, (types, txt)
        else:
            assert "one piece from the floor all the way up to the top of the wall" in txt, (types, txt)
        # AFFIRMATIVE: the noun in the sentence is the noun the model draws.
        assert "skirt" not in txt and "transom" not in txt.split("one piece")[0][-200:], txt

    # A glass kneewall beside a DOOR must NOT earn it: a kneewall bay has a
    # rail and a low panel, and "glass to the floor" erased all six on
    # 069494ca (2026-10-26). It gets the "every window" low-panel sentence.
    with_door = build_gpt_instruction(
        wall_data=walls_json([{"id": "B", "panelTypes": ["door", "oper_kneewall"],
                               "unitDoorStyles": ["sliding", ""]}], kneewall="glass"), **kw)
    assert not reaches(with_door), with_door
    # ...and beside a fixed pane, which never reaches the low-panel sentence,
    # so only _reaches_the_floor's own kneewall test stops it here.
    with_pane = build_gpt_instruction(
        wall_data=walls_json([{"id": "B", "panelTypes": ["fixed_glass", "oper_kneewall"],
                               "unitDoorStyles": ["", ""]}], kneewall="glass"), **kw)
    assert not reaches(with_pane), with_pane

    # ONE solid band anywhere in view and the claim is false, so it is not
    # made. This is the whole guard: the sentence is about EVERY bay.
    solid = build_gpt_instruction(
        wall_data=walls_json([{"id": "B", "panelTypes": ["fixed_glass", "oper_kneewall"],
                               "unitDoorStyles": ["", ""]}], kneewall="solid"), **kw)
    assert not reaches(solid), solid
    # ...and a full-height SOLID PANEL bay kills it too, which the case above
    # cannot prove: a solid kneewall sends the clause down the other branch
    # entirely, so only a solid bay with no kneewall reaches this test.
    panel_bay = build_gpt_instruction(
        wall_data=walls_json([{"id": "B", "panelTypes": ["fixed_glass", "solid_panel"],
                               "unitDoorStyles": ["", ""]}], kneewall="glass"), **kw)
    assert not reaches(panel_bay), panel_bay

    # VISIBLE walls only, like everything else here.
    hidden_solid = walls_json([
        {"id": "B", "panelTypes": ["fixed_glass"], "unitDoorStyles": [""]},
        {"id": "A", "panelTypes": ["oper_kneewall"], "unitDoorStyles": [""]},
    ], kneewall="solid")
    assert reaches(build_gpt_instruction(wall_data=hidden_solid, **kw))
    assert not reaches(build_gpt_instruction(
        wall_data=hidden_solid, **{**kw, "visible_walls": None}))

    # A SCREEN room says insect screen, not glass -- and only when its
    # structure-wide kneewall skirt is off. That band is solid panel / vinyl /
    # hardieboard and lives in screenOptions, NOT in wallData, so a reader
    # given only wallData cannot tell a porch that is mesh to the ground from
    # one with a knee-high band across it.
    scr = walls_json([{"id": "B", "panelTypes": ["screen_t", "screen_t"],
                       "unitDoorStyles": ["", ""]}], kneewall="screen")
    skw = {**kw, "wall_system": "2_inch"}
    off = build_gpt_instruction(
        wall_data=scr, screen_options={"kneewall": {"enabled": False}}, **skw)
    assert f"The insect screen {FLOOR}" in off, off
    assert "glass" not in off, "a screened porch has no glass"
    on = build_gpt_instruction(
        wall_data=scr,
        screen_options={"kneewall": {"enabled": True, "heightIn": "24"}}, **skw)
    assert FLOOR not in on, on
    # Per WALL, the same test scene.html's railOnThisWall makes: a skirt on a
    # wall the camera cannot see does not put one in the picture.
    far = build_gpt_instruction(
        wall_data=scr,
        screen_options={"kneewall": {"enabled": True, "walls": ["C"]}}, **skw)
    assert f"The insect screen {FLOOR}" in far, far
    # FAILS CLOSED. No screenOptions at all (an older payload, a harness) could
    # mean either, and this claim must never be made on a guess.
    assert FLOOR not in build_gpt_instruction(wall_data=scr, **skw)


test_a_room_with_no_kneewall_says_its_glass_reaches_the_floor()
print("kneewall: a room with none says its glass reaches the floor, and a porch says screen")

def test_a_doors_transom_follows_its_material():
    """Same split, one clause over: `door_t` says a transom EXISTS, the material
    says what it is, and `door_t` exposes that control (PANEL_TYPE_FEATURE_MAP)
    while scene.html draws lap courses there on "solid". Found by sweeping for
    the a0729f07 class rather than from a render.

    Falling back to the plain "sliding" phrase is NOT the answer: it says "two
    FULL-HEIGHT glass panels", which is how a transom got deleted in 2026-08-26.
    """
    kw = dict(wall_system="4_inch", wall_color="white", roof_style="under_existing",
              roof_visible=False, visible_walls=["B"])
    wall = lambda t: json.dumps([{
        "id": "B", "panelTypes": ["door_t", "fixed_glass"],
        "unitDoorStyles": ["sliding", ""],
        "unitMaterials": [{"transom": t, "kneewall": "glass"},
                          {"transom": "glass", "kneewall": "glass"}]}])

    glass = build_gpt_instruction(wall_data=wall("glass"), **kw)
    assert "its own glass transom panel above" in glass and "the same width as the door" in glass
    solid = build_gpt_instruction(wall_data=wall("solid"), **kw)
    assert "its own solid panel above" in solid
    assert "glass transom" not in solid, solid
    # Either way the door's own glass must NOT be called full-height, which is
    # the claim that erased a transom the composite had drawn correctly.
    for txt in (glass, solid):
        assert "full-height glass panels" not in txt
        assert "above the door's head rail" in txt


test_a_glass_kneewall_is_never_called_solid()
print("kneewall: the panel TYPE says a section exists, the MATERIAL says what it is")
test_a_doors_transom_follows_its_material()
print("doors: a door's transom is called glass or solid to match what is drawn")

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
    kw = dict(wall_system="4_inch", wall_color="white", wall_data=walls_json(walls),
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
        wall_data=walls_json([{"id": "B", "panelTypes": ["oper_tk", "oper_tk"]}]),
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
    kw = dict(wall_system="4_inch", wall_color="white", wall_data=walls_json(walls),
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
    one = walls_json([{"id": "B", "panelTypes": ["door_t", "oper_tk"],
                       "unitDoorStyles": ["sliding"]}])
    kw = dict(wall_system="4_inch", wall_color="white", roof_style="under_existing",
              roof_visible=False, visible_walls=["B"])
    t1 = build_gpt_instruction(
        wall_data=one, door_spots=[{"wall": "B", "t": 0.1, "index": 1, "bays": 2, "runs": [2]}], **kw)
    assert "Pay very close attention to the door: it is " in t1
    assert "There are 1 of them" not in t1

    many = walls_json([{"id": "B", "panelTypes": ["door_t", "door_t", "oper_tk"],
                        "unitDoorStyles": ["sliding", "sliding"]}])
    t3 = build_gpt_instruction(
        wall_data=many,
        door_spots=[{"wall": "B", "t": 0.1, "index": 1, "bays": 3, "runs": [3]},
                    {"wall": "B", "t": 0.5, "index": 2, "bays": 3, "runs": [3]}],
        **kw)
    assert "Pay very close attention to the 2 doors: each is " in t3, t3
    # The self-contradicting trailer is gone. Several doors used to get NO
    # position ("naming several competes with the image"); 2976bcf2 turned two
    # of four doors into windows on that, so now the bays are named once.
    assert "of them." not in t3
    assert "the leftmost" not in t3
    assert "The 2 doors are panel bays 1 and 2 of the 3 across the sunroom, counting from the left." in t3, t3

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

# ── The gable/wing accent is NAMED (2026-09-17) ─────────────────────────────
# A walled room's gable triangle / studio wing had no textual anchor at all —
# only the patio cover's did. CLAUDE.md parked adding one, suspecting the wing
# was collateral damage from the roof clause and noting a wing sentence costs
# characters where the long variant already lost an A/B.
#
# It is not collateral damage. A screen room's wings came back SOLID on a real
# generation whose instruction says nothing about them anywhere. The composite
# draws them correctly — buildWing fills the shape with screenMat, a dark unlit
# mesh, quite distinct from the lap-coursed panel a solid wing gets — so the
# model is not missing the pixels, it is overriding them with a prior about what
# sits under a porch roof. Same shape as the door WIDTH bug, same fix: state the
# fact the config knows.
_wing_wall = lambda wid, gtype: {
    "id": wid, "widthFt": "12", "heightFt": "8",
    "panelTypes": ["screen", "screen"], "unitDoorStyles": ["", ""],
    "gableGlass": {"glassType": gtype, "count": 2},
}

# A STUDIO carries the wing on the SIDE walls; a GABLE carries it on the front
# wall. Asking for it on a wall that has none would name something with no
# pixels, which is the mistake _door_styles made for eight straight renders.
screen_wings = json.dumps([_wing_wall("A", "uninsulated"), _wing_wall("C", "uninsulated")])
out = build_gpt_instruction(
    wall_system="2_inch", wall_data=screen_wings, roof_style="studio",
    visible_walls=["A", "C"],
)
assert "accent panel above the wall panels" in out, out
assert "insect screen" in out, out
# AFFIRMATIVE. Naming the thing it must NOT be would put that noun in the
# sentence — how hinged doors got painted over sliding ones (2026-07-12).
assert "not a solid" not in out.lower(), out
assert "solid panel" not in out.lower(), out

# Solid wings say so, in the SAME vocabulary the long prompt already uses for
# these materials rather than a second one invented here.
solid = json.dumps([_wing_wall("A", "solid"), _wing_wall("C", "solid")])
out_solid = build_gpt_instruction(
    wall_system="2_inch", wall_data=solid, roof_style="studio",
    visible_walls=["A", "C"],
)
assert "accent panel above the wall panels" in out_solid, out_solid
# (The wall panels ARE mesh and say so since 2026-10-28; only the ACCENT
# sentence must not.)
assert "above the wall panels is charcoal insect screen" not in out_solid, out_solid

# A glass room's glass wing gets NO sentence (user, 2026-11-05, cb14c8bc):
# "the accent panel above the wall panels is glass" drew a transom row.
glass = json.dumps([
    {"id": "B", "panelTypes": ["fixed_glass"], "unitDoorStyles": [""],
     "gableGlass": {"glassType": "uninsulated"}},
])
out_glass = build_gpt_instruction(
    wall_system="4_inch", wall_data=glass, roof_style="gable", visible_walls=["B"],
)
assert "accent panel" not in out_glass and "mesh" not in out_glass, out_glass

# SILENT when it cannot say something true of every visible wing:
#   - a wing the camera cannot see has no pixels to describe
#   - a MIXED room would need a wall NAME, and the visible walls already
#     partition the picture, so a name is a noun the model must map onto it
for label, kw in (
    ("hidden", dict(wall_data=screen_wings, visible_walls=["B"])),
    ("mixed", dict(
        wall_data=json.dumps([_wing_wall("A", "solid"), _wing_wall("C", "uninsulated")]),
        visible_walls=["A", "C"])),
    # A studio's front wall carries no wing at all.
    ("wrong wall", dict(
        wall_data=json.dumps([_wing_wall("B", "uninsulated")]), visible_walls=["B"])),
):
    o = build_gpt_instruction(wall_system="2_inch", roof_style="studio", **kw)
    assert "accent panel" not in o, f"{label}: {o}"

# It must sit BEFORE the kneewall/door pair, never between them: the bay where
# the kneewall band stops IS the door's bay, and those two facts identify it
# only while they are adjacent.
kneed = walls_json([
    {"id": "A", "panelTypes": ["fixed_tk", "door"], "unitDoorStyles": ["", "sliding"],
     "unitMaterials": [{"kneewall": "solid"}, {"kneewall": "glass"}],
     "gableGlass": {"glassType": "uninsulated"}},
])
o = build_gpt_instruction(
    wall_system="4_inch", wall_data=kneed, roof_style="studio",
    visible_walls=["A"], door_spots=[{"wall": "A", "t": 0.8}],
)
if "accent panel" in o and "Pay very close attention to the door" in o:
    assert o.index("accent panel") < o.index("Pay very close attention to the door"), o
print("wings: the end accent panel is named, affirmatively, for visible walls only")


# ── Two doors must not describe each other out of existence (2026-09-19) ─────
def test_two_doors_of_one_style_do_not_contradict_each_other():
    """A door_t on the front wall and a plain door on the side, both sliding.

    An entirely ordinary config, and the `and` join produced a sentence that
    denied itself inside the highest-emphasis position in the instruction:

        Pay very close attention to the 2 doors: they are a sliding glass
        patio door, two glass panels ... under a separate glass transom panel
        ... and a sliding glass patio door, two FULL-HEIGHT glass panels ...

    That is the 2026-08-26 transom deletion exactly -- "full-height" is a
    claim about panel height and it is false about the door standing next to
    this one -- arriving through the join instead of through the phrase table,
    which is why the _t variants could not catch it. It is also the same noun
    twice, near-verbatim.

    Found by sweeping the renderer's own doorSpots across camera positions,
    not from a render: it needs two doors on two different walls with the
    camera off the right-hand corner, which no fixture had.
    """
    kw = dict(wall_system="4_inch", wall_color="white", roof_style="studio",
              roof_visible=True, visible_walls=["B", "C"])
    spots = [{"wall": "B", "t": 0.58, "index": 4, "bays": 6, "runs": [4, 2]},
             {"wall": "C", "t": 0.80, "index": 5, "bays": 6, "runs": [4, 2]}]
    mixed = walls_json([
        {"id": "B", "panelTypes": ["oper_tk", "door_t"], "unitDoorStyles": ["", "sliding"]},
        {"id": "C", "panelTypes": ["door", "oper_tk"], "unitDoorStyles": ["sliding", ""]},
    ])
    txt = build_gpt_instruction(wall_data=mixed, door_spots=spots, **kw)

    # ONE description, and it claims neither the transom nor full-height --
    # what is left is true of both doors.
    assert txt.count("sliding glass patio door") == 1, txt
    assert "full-height" not in txt, txt
    assert "transom" not in txt, txt
    # The parts that identify a slider at all are still there.
    assert "central stile" in txt and "C-shaped pull" in txt
    # ...and the lead agrees with the one description it introduces.
    assert "Pay very close attention to the 2 doors: each is " in txt, txt

    # Two GENUINELY different styles are two different objects and both are
    # still named -- this must not collapse everything to one phrase.
    two_styles = walls_json([
        {"id": "B", "panelTypes": ["door", "oper_tk"], "unitDoorStyles": ["sliding", ""]},
        {"id": "C", "panelTypes": ["door", "oper_tk"], "unitDoorStyles": ["french", ""]},
    ])
    both = build_gpt_instruction(wall_data=two_styles, door_spots=spots, **kw)
    assert "sliding glass patio door" in both and "french double doors" in both, both
    assert "Pay very close attention to the 2 doors: they are " in both, both

    # ONE door of each variant on its own keeps its full wording -- the merge
    # may only fire when a style is in view under more than one variant, or it
    # would delete the transom fact from every room that has one.
    assert "transom" in " ".join(_door_phrases(["sliding_t"], True))
    assert "full-height" in " ".join(_door_phrases(["sliding"], True))
    # A SOLID transom collapses the same way rather than arguing with a glass
    # one, and a screen door pair does too.
    for keys in (["sliding_t", "sliding_ts"], ["screen_door", "screen_door_t"]):
        merged = _door_phrases(keys, True)
        assert len(merged) == 1, (keys, merged)
        assert "transom" not in merged[0], (keys, merged)


test_two_doors_of_one_style_do_not_contradict_each_other()
print("doors: two of one style say only what is true of both")


# ── The instruction uses ONE noun for the structure (2026-09-19) ─────────────
def test_the_position_phrase_uses_the_callers_noun():
    """A screened porch's instruction opened "photorealistic screened porch"
    and closed "Change ONLY the drawn screened porch", and said "panel bay 3
    of the 5 across the SUNROOM" in between.

    A second noun for the same object is the thing this builder refuses to do
    with wall names, for the same reason: it is a noun the model has to map
    onto the image, and every time this project handed it one it drew one.

    The ROOF sentence's own "sunroom" is deliberate and stays -- it says so in
    place, being the wording the measured A/B shipped with.
    """
    wd = walls_json([{"id": "B", "panelTypes": ["screen_door", "screen", "screen"],
                      "unitDoorStyles": ["screen", "", ""]}], kneewall="screen")
    kw = dict(wall_color="white", roof_style="studio", roof_visible=False,
              visible_walls=["B"],
              door_spots=[{"wall": "B", "t": 0.1, "index": 1, "bays": 3, "runs": [3]}])
    porch = build_gpt_instruction(wall_system="2_inch", wall_data=wd, **kw)
    assert "across the screened porch" in porch, porch
    assert "sunroom" not in porch, porch

    room = build_gpt_instruction(wall_system="4_inch", wall_data=walls_json(
        [{"id": "B", "panelTypes": ["door", "oper_tk", "oper_tk"],
          "unitDoorStyles": ["sliding", "", ""]}]), **kw)
    assert "across the sunroom" in room, room

    # The region-only fallback (an older renderer reports no index) carries the
    # noun too, and drops its duplicate when the ordinal is present.
    far = build_gpt_instruction(
        wall_system="2_inch", wall_data=wd,
        **{**kw, "door_spots": [{"wall": "B", "t": 0.05}]})
    assert "at the far left end of the screened porch" in far, far
    assert "across the screened porch, at the far left end." in porch.replace(
        "the leftmost of the 3 panel bays ", ""), porch


test_the_position_phrase_uses_the_callers_noun()
print("nouns: the whole instruction calls the structure one thing")


def test_an_unsplit_transom_over_a_split_kneewall_is_stated():
    """5d4f7c79 (2026-10-26): oper_tk bays, split kneewall, unsplit transom.
    The meeting stile and the kneewall mullion make one line up to the transom
    rail, and the model ran it on through the transom. Say it is one piece."""
    kw = dict(wall_system="4_inch", wall_color="white", roof_style="studio",
              roof_visible=True, visible_walls=["B"])
    ONE = "the transom across the top of each window is one single piece"
    real = [{"id": "B", "panelTypes": ["oper_tk"] * 4, "unitDoorStyles": [""] * 4,
             "splitKneewall": True, "splitTransom": False}]
    txt = build_gpt_instruction(wall_data=walls_json(real, kneewall="glass"), **kw)
    assert ONE in txt, txt
    # ...AND the kneewall split, in the same sentence. The transom half alone
    # made the regenerate drop the kneewall split too.
    assert "low panel at the bottom of each window is two panes" in txt, txt
    # AFFIRMATIVE: the divider it is preventing is not named.
    assert "divider" not in txt and "split" not in txt, txt
    # Both split: there is no line to carry on, so nothing is said.
    both = [{**real[0], "splitKneewall": True, "splitTransom": True}]
    assert ONE not in build_gpt_instruction(wall_data=walls_json(both, kneewall="glass"), **kw)
    # Neither split: the e940d1c9 one-pane sentence instead, never "two panes".
    neither = build_gpt_instruction(wall_data=walls_json(
        [{**real[0], "splitKneewall": False, "splitTransom": False}], kneewall="glass"), **kw)
    assert "one single pane across" in neither and "two panes" not in neither, neither
    # VISIBLE walls only.
    hidden = [{**real[0], "id": "A"},
              {"id": "B", "panelTypes": ["oper_tk"], "unitDoorStyles": [""]}]
    assert "two panes side by side" not in build_gpt_instruction(
        wall_data=walls_json(hidden, kneewall="glass"), **kw)
    # No transom section above the split kneewall: nothing to say.
    nok = [{**real[0], "panelTypes": ["oper_kneewall"] * 4}]
    assert "two panes side by side" not in build_gpt_instruction(
        wall_data=walls_json(nok, kneewall="glass"), **kw)


test_an_unsplit_transom_over_a_split_kneewall_is_stated()
print("transom: unsplit over a split kneewall is stated as one piece")


# A SCREENED PORCH'S MESH IS SEE-THROUGH (user, 2026-10-28: "black slates").
# Screen rooms only; a glass room and a patio cover never get it.
_mesh = "partly see-through, so the inside of the porch shows softly through it"
assert _mesh in build_gpt_instruction(wall_system="2_inch", wall_data=solid, roof_style="studio")
assert _mesh not in build_gpt_instruction(wall_system="4_inch", wall_data=glass, roof_style="studio")
assert _mesh not in build_gpt_instruction(wall_system="2_inch", roof_style="roof_only")
print("screen mesh: a screened porch is told its mesh is see-through, nothing else is")

# The overhang sentence rides with the shingle sentence: walled rooms only,
# and never when the roof is out of view.
_wall = build_gpt_instruction(wall_color="white", wall_data=wall_data(), roof_style="gable")
assert "overhang past the walls" in _wall, _wall
assert "overhang past" not in build_gpt_instruction(wall_color="white", wall_data=wall_data(), roof_style="gable", roof_visible=False)
assert "overhang past" not in build_gpt_instruction(wall_color="white", wall_data=wall_data(), roof_style="under_existing")
print("overhang: said beside the shingles, only when the roof is drawn and in view")


# ONE PANE, AND TRANSOMS THAT LINE UP (session e940d1c9, user 2026-11-12).
# V1: the model ran a sliding window's meeting stile down through an unsplit
# glass kneewall. V2: it made the door_t doors taller, shrinking their transoms
# below the oper_tk transoms round the corner. Both composites were right.
def test_one_pane_kneewall_and_transoms_line_up():
    kw = dict(wall_system="4_inch", wall_color="white", roof_style="under_existing",
              visible_walls=["B", "C"])
    def room(b, c, split=False, th=("", ""), kh=("", ""), bh="112", ch="112"):
        ws = [{"id": "B", "panelTypes": b, "unitDoorStyles": ["sliding"] * len(b),
               "heightIn": bh, "unitTransomHeights": [th[0]] * len(b),
               "unitKneewallHeights": [kh[0]] * len(b), "splitKneewall": split},
              {"id": "C", "panelTypes": c, "unitDoorStyles": ["sliding"] * len(c),
               "heightIn": ch, "unitTransomHeights": [th[1]] * len(c),
               "unitKneewallHeights": [kh[1]] * len(c), "splitKneewall": split}]
        return build_gpt_instruction(wall_data=walls_json(ws, kneewall="glass"), **kw)
    ONE = "one single pane across the full width of the window"
    LINE = "line up at one height across the whole"
    e940 = room(["door_t", "door_t"], ["oper_tk", "oper_tk"])
    # Plural follows the door count the lead sentence uses (door_spots).
    e940 = build_gpt_instruction(wall_data=walls_json([
        {"id": "B", "panelTypes": ["door_t", "door_t"], "unitDoorStyles": ["sliding"] * 2,
         "heightIn": "112", "unitTransomHeights": ["", ""], "unitKneewallHeights": ["", ""]},
        {"id": "C", "panelTypes": ["oper_tk", "oper_tk"], "unitDoorStyles": ["sliding"] * 2,
         "heightIn": "112", "unitTransomHeights": ["", ""], "unitKneewallHeights": ["", ""]}],
        kneewall="glass"), door_spots=[{"wall": "B", "t": 0.12}, {"wall": "B", "t": 0.40}], **kw)
    assert ONE in e940 and LINE in e940, e940
    assert "transom across the top of each window is one single piece" in e940
    assert "the same as the glass above it" not in e940, e940
    assert "transoms over the doors are" in e940  # two doors, plural
    one_door = room(["door_t", "oper_tk"], ["oper_tk", "oper_tk"])
    assert "transom over the door is" in one_door, one_door
    # A split kneewall is the 5d4f7c79 clause's job; the two never co-fire.
    split = room(["door_t"], ["oper_tk", "oper_tk"], split=True)
    assert ONE not in split and "two panes side by side" in split, split
    # A fixed window has no meeting stile to continue: old sentence, unchanged.
    fixed = room(["door_t"], ["fixed_tk", "oper_tk"])
    assert ONE not in fixed and "the same as the glass above it" in fixed, fixed
    # No transom on the windows: kneewall half only, no transom claims.
    no_t = room(["door"], ["oper_kneewall", "oper_kneewall"])
    assert ONE in no_t and "one single piece too" not in no_t and LINE not in no_t, no_t
    # Transom line: only when true by construction.
    assert LINE not in room(["door_t"], ["oper_tk"], th=("18", "24"))     # heights differ
    assert LINE not in room(["door_t"], ["oper_tk"], bh="112", ch="116")  # walls differ
    assert LINE not in room(["door_t"], ["door_t"])                       # no window
    assert LINE not in room(["oper_tk"], ["oper_tk"])                     # no door
    assert LINE not in room(["door_t", "door"], ["oper_tk"])              # a door with no transom
    # buildPanel squeezes transom + kneewall over 70% to 25% each; a door keeps
    # its transom, so they would not line up.
    assert LINE not in room(["door_t"], ["oper_tk"], th=("40", "40"), kh=("40", "40"))
    assert LINE in room(["door_t"], ["oper_tk"], th=("18", "18"), kh=("24", "24"))
    # Never on a screened porch (a screen door's transom sits lower on purpose).
    assert LINE not in build_gpt_instruction(wall_system="2_inch", wall_data=walls_json([
        {"id": "B", "panelTypes": ["screen_door_t", "screen_t"], "heightIn": "112",
         "unitTransomHeights": ["", ""]}]), roof_style="studio")
    assert len(e940) < 1400, len(e940)


test_one_pane_kneewall_and_transoms_line_up()
print("e940d1c9: one-pane kneewall and transom line, only when true of every bay")


# THE DOORS REACH THE FLOOR (session dc5d8977, user 2026-11-17). Three door_t
# sliders on B, one oper_tk on C. The one-pane sentence says "each window" is
# two sliding halves under a transom, which a door_t is too; the model gave two
# of the three doors a low panel. The doors' floor fact now follows the door
# phrase, and ONLY where that sentence fires: every other prompt is unchanged.
def test_doors_reach_floor_beside_one_pane_windows():
    kw = dict(wall_system="4_inch", wall_color="white", roof_style="under_existing",
              visible_walls=["B", "C"])
    def room(b, c, split=False, spots=None):
        ws = [{"id": "B", "panelTypes": b, "unitDoorStyles": ["sliding"] * len(b),
               "heightIn": "112", "splitKneewall": split},
              {"id": "C", "panelTypes": c, "unitDoorStyles": ["sliding"] * len(c),
               "heightIn": "112", "splitKneewall": split}]
        return build_gpt_instruction(wall_data=walls_json(ws, kneewall="glass"),
                                     door_spots=spots, **kw)
    FLOOR = "Each window stands on its low glass panel, so the"
    dc5 = room(["door_t"] * 3, ["oper_tk"],
               spots=[{"wall": "B", "t": t} for t in (0.06, 0.23, 0.46)])
    assert FLOOR in dc5 and "the 3 doors are the only bays whose glass runs all the way down to the floor" in dc5, dc5
    # After the door phrase, never before it: it is about the doors.
    assert dc5.index("Pay very close attention to the 3 doors") < dc5.index(FLOOR), dc5
    assert "the door is the only bay" in room(["door_t"], ["oper_tk"])
    # Not where the one-pane sentence does not fire: those prompts are byte-identical.
    for b, c, sp in [(["door_t"], ["fixed_tk", "oper_tk"], False),   # fixed window
                     (["door_t"], ["oper_tk"], True),                 # split kneewall
                     (["oper_tk"], ["oper_tk"], False),               # no door
                     (["door_t"], ["door_t"], False)]:                # no window
        assert FLOOR not in room(b, c, sp), (b, c, sp)
    # A door on a hidden wall is not in view: no claim about it.
    hidden = build_gpt_instruction(wall_data=walls_json([
        {"id": "A", "panelTypes": ["door_t"], "unitDoorStyles": ["sliding"], "heightIn": "112"},
        {"id": "B", "panelTypes": ["oper_tk"], "unitDoorStyles": ["sliding"], "heightIn": "112"}],
        kneewall="glass"), **kw)
    assert FLOOR not in hidden, hidden
    # Solid kneewalls keep their own measured sentence.
    solid = build_gpt_instruction(wall_data=walls_json([
        {"id": "B", "panelTypes": ["door_t", "oper_tk"], "unitDoorStyles": ["sliding"] * 2}]),
        **kw)
    assert "stands on a solid kneewall panel" in solid and FLOOR not in solid, solid
    assert len(dc5) < 1400, len(dc5)


test_doors_reach_floor_beside_one_pane_windows()
print("dc5d8977: doors reach the floor beside one-pane windows, only there")


# ── SUNLIGHT and the HIDDEN-ROOF EDGE (user, 2026-11-16, 0c065d7a) ────────────
# A studio shot from below its own roof: the shingle sentence is dropped (819de3bc,
# never name a roof surface with no pixels) but the EDGE still overhangs, and
# every walled room is told to take the photo's sun and cast a shadow.
_wd = wall_data()
low = build_gpt_instruction(wall_data=_wd, roof_style="studio", roof_visible=False)
assert "done with shingles" not in low, low
assert "real, finished roof eave" in low and "as drawn" not in low.split("Make the top edge")[1], low
up = build_gpt_instruction(wall_data=_wd, roof_style="studio", roof_visible=True)
assert "roof eave" not in up and "Its edges overhang" in up, up
ue = build_gpt_instruction(wall_data=_wd, roof_style="under_existing", roof_visible=False)
assert "overhang" not in ue, "no new roof under an existing one: no edge to describe"
for t in (low, up, ue):
    # The sunlight sentence was tried and REMOVED the same day (one paid render,
    # no visible effect: the model copies the composite's lighting).
    assert "sunlight" not in t, t
cover = build_gpt_instruction(roof_style="roof_only", roof_visible=False, wall_data="[]")
assert "overhang" not in cover, cover
print("a hidden roof still names its overhanging edge")

# WHAT THE ROOM STANDS ON (2026-11-24): the drawn deck, or a base that meets
# the ground on a new build. Known values only.
def _under(roof="studio", n=2, **wall):
    ws = [{"id": i, "panelTypes": ["fixed_glass"], **wall} for i in "BCA"[:n]]
    return build_gpt_instruction("4_inch", "white", json.dumps(ws), roof_style=roof)


_d = dict(elevIn=60, lattice=None, skirting=None, skirtBoard=False, brace=False)
assert "new wood deck frame" not in _under() and "thin concrete foundation" in _under()
assert "new concrete slab" in _under(foundation="slab")
assert "existing deck floor" in _under(foundation="existing_deck")
assert "concrete" not in _under(foundation="existing_deck")
assert "concrete foundation" not in _under("under_existing"), "it stands on what is there"
assert "concrete foundation" not in _under(n=1), "a nook's porch is there"
_open = _under(deck={**_d, "brace": True})
assert "Y-shaped wood braces" in _open and "and the deck under it" in _open
assert "concrete" not in _open and "lattice" not in _open
_lat = _under(deck={**_d, "lattice": "wood", "skirtBoard": True})
assert "natural wood diagonal lattice" in _lat and "trim board" in _lat and "posts" not in _lat.split("deck frame")[1].split("Change ONLY")[0]
assert "white vinyl diagonal lattice" in _under(deck={**_d, "lattice": "vinyl"})
assert "vertical vinyl siding" in _under(deck={**_d, "skirting": "vertical"})
assert "new wood deck frame" in _under("under_existing", deck=_d), "a deck is drawn under any roof"
print("under the room: deck, skirting, bracing, or a base that meets the ground")

# MIXED KNEEWALLS IN VIEW (6520cec8, 2026-12-01): B's two operables on GLASS
# kneewalls, C's one operable on SOLID hardieboard. "Keep the solid kneewall
# sections" named no bay and the model sided all three windows. The prompt now
# says which side of the corner the solid band is on.
_g = {"transom": "glass", "kneewall": "glass", "kneewallSolidStyle": "hardieboard"}
_s = {**_g, "kneewall": "solid"}
_mixed = json.dumps([
    {"id": "B", "heightIn": "90", "panelTypes": ["oper_tk", "door_t", "door_t", "oper_tk"], "unitMaterials": [_g] * 4},
    {"id": "C", "heightIn": "90", "panelTypes": ["oper_tk"], "unitMaterials": [_s]},
])
_spots = [{"wall": "B", "t": 0.18, "index": 2, "bays": 5, "widthRatio": 0.53, "runs": [4, 1]},
          {"wall": "B", "t": 0.36, "index": 3, "bays": 5, "widthRatio": 0.71, "runs": [4, 1]}]
_mx = build_gpt_instruction("4_inch", "white", _mixed, "under_existing", visible_walls=["B", "C"], door_spots=_spots)
assert "only under the window right of the outside corner; each window left of it has a glass low panel, like the glass above it" in _mx, _mx
# 1600, not 1400: this room also gets the doors' bay sentence (2976bcf2), the
# real 6520cec8 prompt is 1,484. A runaway guard, not a quality ceiling.
assert len(_mx) < 1600, len(_mx)
# No door spots = no side known: counts instead, never a guessed side.
_mx2 = build_gpt_instruction("4_inch", "white", _mixed, "under_existing", visible_walls=["B", "C"])
assert "Only 1 of the 3 windows stands on a solid kneewall" in _mx2 and "right of" not in _mx2, _mx2
# One material in view says nothing new: C hidden -> all glass, no mixed sentence.
assert "only under" not in build_gpt_instruction("4_inch", "white", _mixed, "under_existing", visible_walls=["B"], door_spots=_spots)
print("mixed glass/solid kneewalls in view name which side is solid")

# UNDER AN EXISTING ROOF a SOLID gable/wing is named (2026-12-15, e1fd1d7e:
# drawn solid, came back glass, because the wing clause had no under_existing
# entry). Carriers are the walls with a gable panel, only with wings on.
_ue = json.dumps([
    {"id": "A", "heightIn": "96", "panelTypes": ["oper_tk"], "gableGlass": None},
    {"id": "B", "heightIn": "96", "panelTypes": ["oper_tk", "door_t"], "gableGlass": {"count": 2, "glassType": "solid", "solidStyle": "panel"}},
    {"id": "C", "heightIn": "96", "panelTypes": ["oper_tk"], "gableGlass": None},
])
_on = build_gpt_instruction("4_inch", "white", _ue, "under_existing", visible_walls=["B", "C"], include_gable_wings=True)
assert "The accent panel above the wall panels is" in _on, _on
assert "The accent panel" not in build_gpt_instruction("4_inch", "white", _ue, "under_existing", visible_walls=["B", "C"], include_gable_wings=False), "walls only: no sentence"
assert "The accent panel" not in build_gpt_instruction("4_inch", "white", _ue, "under_existing", visible_walls=["C"], include_gable_wings=True), "hidden gable: no sentence"
_ueg = _ue.replace('"solid"', '"g1"')
assert "The accent panel" not in build_gpt_instruction("4_inch", "white", _ueg, "under_existing", visible_walls=["B", "C"], include_gable_wings=True), "glass gable: no sentence"
print("under an existing roof a solid gable/wing is named")

# A SOLID accent is opaque, and the same material as solid panels of the same
# style in view (2026-12-15, e1fd1d7e: it came back as frosted glass beside a
# solid white kneewall and transom).
_sk = json.dumps([
    {"id": "B", "heightIn": "96", "panelTypes": ["oper_tk"], "unitMaterials": [{"kneewall": "solid", "kneewallSolidStyle": "panel", "transom": "glass"}],
     "gableGlass": {"count": 2, "glassType": "solid", "solidStyle": "panel"}},
])
assert "smooth solid aluminum: opaque, the same solid material as the solid panels below it" in build_gpt_instruction(
    "4_inch", "white", _sk, "under_existing", visible_walls=["B"], include_gable_wings=True)
_sv = _sk.replace('"kneewallSolidStyle": "panel"', '"kneewallSolidStyle": "vinyl"')
_o = build_gpt_instruction("4_inch", "white", _sv, "under_existing", visible_walls=["B"], include_gable_wings=True)
assert "smooth solid aluminum, opaque." in _o and "the same solid material" not in _o, _o
print("a solid accent is opaque, and matches solid panels of its style in view")

# SEVERAL DOORS ARE PLACED (2976bcf2, 2026-12-16): four sliding doors left of
# the corner, two operable windows right of it, and the model turned two doors
# into windows. The prompt said how many doors, never which bays.
from app.prompt_builder import _door_position_phrase as _dpp
_sp = lambda i, b, r: {"wall": "B", "t": 0.1 * i, "index": i, "bays": b, "runs": r}
assert _dpp([_sp(i, 6, [4, 2]) for i in (1, 2, 3, 4)]) == "The 4 doors are the 4 bays to the left of the outside corner. "
assert _dpp([_sp(i, 6, [2, 4]) for i in (3, 4, 5, 6)]) == "The 4 doors are the 4 bays to the right of the outside corner. "
assert _dpp([_sp(i, 4, [4]) for i in (1, 3)]) == "The 2 doors are panel bays 1 and 3 of the 4 across the sunroom, counting from the left. "
assert _dpp([_sp(i, 4, [2, 2]) for i in (1, 2, 3, 4)]) == "", "every bay a door: nothing to tell apart"
assert _dpp([{"wall": "B", "t": 0.1}, {"wall": "B", "t": 0.3}]) == "", "older renderer, no index: unchanged"
_bt = build_gpt_instruction("4_inch", "white", json.dumps([
    {"id": "B", "heightIn": "112", "panelTypes": ["door_t"] * 4, "unitMaterials": [{"transom": "glass", "kneewall": "glass"}] * 4, "unitDoorStyles": ["sliding"] * 4},
    {"id": "C", "heightIn": "112", "panelTypes": ["oper_tk"] * 2, "unitMaterials": [{"transom": "glass", "kneewall": "glass"}] * 2},
]), "under_existing", visible_walls=["B", "C"], door_spots=[_sp(i, 6, [4, 2]) for i in (1, 2, 3, 4)])
assert "The 4 doors are the 4 bays to the left of the outside corner." in _bt, _bt
print("several doors in view: which bays they are is stated")
