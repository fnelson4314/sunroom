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

# Two doors: say how many and stop. Naming two positions in one sentence starts
# competing with the image instead of pointing at it.
two = pos([{"wall": "B", "t": 0.1}, {"wall": "B", "t": 0.8}])
assert "There are 2 of them." in two, two
assert "far left" not in two and "far right" not in two, two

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
