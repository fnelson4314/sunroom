from app.database import supabase
import logging
import json
import re

logger = logging.getLogger(__name__)

# ─── Prompt constants ─────────────────────────────────────────────────────────

def _frame_color_word(wall_color: str) -> str:
    """AI-facing color word for the frame. The internal key stays "tan" (DB /
    state / scene.html fcHex all use it), but the bare word "tan" reads to a
    model as a medium-dark khaki tone — which is what the composite used to
    render before it was lightened to a cream (user 2026-07-14, applies to
    both product lines). Say "light cream" so the text description matches
    the now-lighter composite pixels instead of pulling against them."""
    color = (wall_color or "white").strip().lower()
    # Tan wording ladder — measured against the real installed photos, 2026-08-19.
    # The WORD dominated here: swapping fcHex barely moved the rendered tone while
    # each of these changed it completely, so tune the word first.
    # WHY the hex looked inert is now known (2026-08-22): the light rig compresses
    # the top half of the albedo range into ~35 points, so every value anyone
    # tried sat in a dead band. See the fcHex comment in scene.html — the hex is a
    # real lever now, and this word has to keep agreeing with it.
    #   "tan"                  → medium khaki (pre-2026-07-14)
    #   "light cream"          → plastic YELLOW; the cartoonish look users flagged
    #   "soft warm grey-beige" → near-WHITE, lost the tan identity entirely
    #   "warm sandstone beige" → saturated ORANGE-tan, overshot the other way
    #   "pale almond"          → CARTOONISH CREAM again (user, 2026-11-05,
    #                            d1ad538b: posts rendered (200,193,177) beside
    #                            a composite frame at (187,191,190)). The
    #                            composite's tan was lightened to 0xdccfb0 on
    #                            2026-10-28 and the word never followed it.
    #   "warm off-white"       → current, unmeasured. Kept short on purpose:
    #                            the roof-only prompt sits at its 700 cap. Says what
    #                            the composite and the 3D view now show: white
    #                            first, a touch warm. If it comes back pure
    #                            white, the step back is "almond white".
    # Bronze gets the same treatment, and for the same reason (2026-08-22, user
    # with the real photo beside the render). The bare word "bronze" reads to the
    # model as a warm metallic COPPER and it painted milk chocolate; the real
    # installed finish measures (62,63,62) — a NEUTRAL dark charcoal with zero
    # red-blue spread. "dark bronze" is the industry name for exactly that finish,
    # so the model has seen it on real window products, and it pushes the right
    # way. Paired with the composite fix (frameMat's unlit bronze is now a neutral
    # 0x0f0f0f instead of a warm 0x0a0705), which is the measured half of this.
    if color == "tan":
        return "warm off-white"
    if color == "bronze":
        return "dark bronze"
    return color

# Built per-render with the ACTUAL frame colour so it never conflicts with the
# config (was hardcoded "white ... brick house"). Matches the LoRA's training
# caption style: "SUNRM, a <colour> aluminum-framed sunroom ...". The roof,
# house type, and "attached" wording are intentionally NOT here — the roof is
# described once by roof_fragment, and the real house is already in the photo.
def quality_prefix(frame_color: str, is_screen_room: bool = False) -> str:
    color = _frame_color_word(frame_color)
    if is_screen_room:
        # A screen room has NO glass. The glass wording below is the single most
        # damaging thing you can hand FLUX over a screened-porch composite — it
        # paints window panes and sky reflections onto the insect screen.
        return (
            f"SUNRM, photorealistic exterior photo of a {color} aluminum-framed "
            f"screened porch with large charcoal insect screen mesh panels, "
            f"matte dark screen mesh that you can see through into a shaded "
            f"interior, no glass anywhere, attached to the house, "
        )
    # Glass wording walks a line between two observed seed-failure poles:
    # "mirror the bright blue sky / bright reflections" produced saturated milky-
    # BLUE glass on some seeds, while nothing fought fully-opaque BLACK glass on
    # others (2026-07-12 batch). Describe the middle: lightly tinted, softly
    # reflective, partially see-through with the interior visible.
    return (
        f"SUNRM, photorealistic exterior photo of a {color} aluminum-framed "
        f"sunroom with large glass walls of clear lightly tinted glass, the "
        f"interior softly visible through the panes, gentle sky reflections on "
        f"the glass, light and airy, attached to the house, "
    )

# Affirmative realism cues only (the model ignores the negative prompt, so the
# anti-cartoon guards have to live here as positive descriptors). Deliberately no
# negation words like "not a render" — FLUX latches onto the noun, not the "not".
QUALITY_SUFFIX = (
    "natural daylight, consistent soft shadows, realistic muted colors, "
    "true-to-life architectural photograph, high detail, sharp focus"
)

NEGATIVE_PROMPT = (
    "glass roof, transparent roof, polycarbonate roof, glass ceiling, greenhouse roof, "
    "cartoon, illustration, painting, sketch, render, CGI, 3D, "
    "warped, distorted, floating, unrealistic proportions, "
    "blurry, oversaturated, artifacts, watermark, text, "
    "mismatched lighting, disconnected from house, hovering, "
    "conservatory, Victorian, greenhouse, "
    "glass roof, transparent roof, glass ceiling, crystal roof, "
    "polycarbonate roof, clear roof panels, see-through roof, "
    "garden room, orangery, lean-to, "
    "furniture, chairs, patio furniture, people, plants, tables, "
    "too many windows, extra panels, wrong number of panels, "
    "octagonal roof, bay window, victorian conservatory, round roof, "
    "pyramid roof, glass ceiling, polycarbonate panels"
)

# Appended for 2_inch screen rooms. Everything that would turn insect screen back
# into glazing.
SCREEN_NEGATIVE_EXTRA = (
    ", glass walls, glass panels, window panes, windows, glazing, "
    "reflections, sky reflection, mirrored glass, shiny panels, "
    "sliding glass door, solid walls, "
    "brick, brick wall, brick kneewall, red brick, masonry, stone, stone veneer"
)

# ─── Panel type → readable description ───────────────────────────────────────

# New IDs: "door" / "door_t". Old IDs kept for backward compat with saved drafts.
PANEL_TYPE_DESCRIPTIONS = {
    "fixed_glass":    "fixed glass panel",
    "fixed_transom":  "fixed glass panel with transom",
    "fixed_kneewall": "fixed glass panel with kneewall",
    "fixed_tk":       "fixed glass panel with transom and kneewall",
    "oper_kneewall":  "operable sliding window with kneewall",
    "oper_tk":        "operable sliding window with transom and kneewall",
    # New door IDs — style is resolved in _describe_panel from unitDoorStyles
    "door":           "door",
    "door_t":         "door with transom above",
    # Legacy IDs — kept for backward compat
    "sliding_door":   "sliding glass door",
    "sliding_door_t": "sliding glass door with transom above",
    "solid_panel":    "solid aluminum panel",
    # Screen rooms (2_inch). NOT glass — describing these as glass panels is what
    # made FLUX paint window panes over a screened porch.
    "screen":         "charcoal insect screen mesh panel, no glass",
    "screen_t":       "charcoal insect screen mesh panel with a screen transom above, no glass",
    "screen_door":    "hinged full-view screen door, all insect screen mesh divided by a single horizontal mid rail across the middle, with a lever handle, no glass and no solid kick panel",
    "screen_door_t":  "hinged full-view screen door, all insect screen mesh with a horizontal mid rail across the middle and a screen transom above, with a lever handle, no glass and no solid kick panel",
}

DOOR_STYLE_DESCRIPTIONS = {
    "sliding": "wide sliding glass patio door with two large full-height glass panels that slide horizontally and a vertical pull handle, not a hinged entry door",
    "entry":   "single hinged entry door",
    "storm":   "storm door",
    "french":  "french double doors, two hinged glass doors",
}

# Position labels depend on WHICH pair of walls is rendered (the camera combo):
# the side wall recedes on the left, the front wall faces the camera. Hardcoded
# labels (old behavior) told FLUX that B was a side wall and C faced the camera
# even in an AB view where B IS the front wall and C isn't in frame at all —
# the repaint then scrambled panel layouts trying to obey a wrong description.
WALL_POSITION_BY_COMBO = {
    "AB": {
        "A": "left side wall (recedes away from the camera)",
        "B": "front wall (faces the camera)",
    },
    "BC": {
        "B": "left side wall (recedes away from the camera)",
        "C": "front wall (faces the camera)",
    },
    # A 3-wall capture (_6pt: the square where the room meets a FLAT house wall
    # plus two ground flags). The renderer draws ALL THREE — server.js forces
    # combo="ABC" and scene.html puts A at x=0, B across the front, C mirrored
    # at x=wallW_C — so unlike the pairs above nothing is off-camera and nothing
    # may be omitted. Falling through to "BC" here (which is what an unlisted
    # combo used to do) dropped wall A from the description entirely and then
    # called B a side wall and C the front, i.e. the two walls it did describe
    # were both in the wrong place.
    "ABC": {
        "A": "left side wall (recedes away from the camera)",
        "B": "front wall (faces the camera)",
        "C": "right side wall (recedes away from the camera)",
    },
}


def _resolve_combo(walls: list, wall_combo: str) -> str:
    """Explicit combo wins; otherwise infer from the wall set (mirrors the
    renderer's fallback): A present without C → AB, else BC.

    "ABC" is the 3-wall capture, where all three walls are drawn. It is only
    ever explicit: the wall SET cannot tell a 3-wall capture from a 3-wall room
    photographed as a 2-wall L (both have walls A, B and C, but the L renders
    just one pair), so guessing it here would describe three walls over a
    composite showing two. The renderer knows which it drew and reports it —
    see the combo reconciliation in tasks.py.
    """
    if wall_combo in ("AB", "BC", "ABC"):
        return wall_combo
    ids = {w.get("id") for w in walls}
    return "AB" if ("A" in ids and "C" not in ids) else "BC"


def _panel_has_transom(panel_type_id: str) -> bool:
    """True for every panel type that carries a transom: fixed_transom,
    fixed_tk / oper_tk, door_t / sliding_door_t / screen_t / screen_door_t."""
    pt = str(panel_type_id)
    return "transom" in pt or pt.endswith(("_t", "_tk"))


# Door panel type ids (new + legacy + screen) — used to repeat the door
# description at the end of the wall clause so FLUX weights it properly.
DOOR_PANEL_TYPES = {
    "door", "door_t", "sliding_door", "sliding_door_t",
    "screen_door", "screen_door_t",
}

# AFFIRMATIVE-ONLY door wording for the end-of-clause emphasis. Never reuse
# DOOR_STYLE_DESCRIPTIONS here: the sliding one contains "not a hinged entry
# door", and repeating it DOUBLED the "hinged entry door" noun — FLUX latched
# onto the noun and painted hinged doors (2026-07-12 regression).
DOOR_STYLE_EMPHASIS = {
    "sliding":       "a wide sliding glass patio door with two full-height sliding glass panels and a tall dark vertical pull handle",
    "french":        "french double doors with two glass door leaves meeting at the center",
    "entry":         "a single hinged entry door",
    "storm":         "a storm door",
    "screen_door":   "a hinged full-view screen door of insect mesh with a horizontal mid rail and lever handle",
    "screen_door_t": "a hinged full-view screen door of insect mesh with a horizontal mid rail and lever handle",
}


# Door wording for the GPT path — SEPARATE from DOOR_STYLE_EMPHASIS above,
# because scene.html draws different door hardware per repaint mode and the words
# have to match the pixels the model is actually looking at.
#
# Verified against scene.html on 2026-08-25 (the mode-aware blocks are gated on
# GLASS_STYLE === "kontext", and the live mode is "gpt", so gpt takes every else
# branch):
#
#   sliding  bold central meeting stile (fw*1.7) + a near-black, vertically
#            stretched C-shaped pull on the moving leaf's outer stile. NO kick
#            rail, NO threshold - those are kontext-only.
#   french   two hinged leaves in 6in frames, a knob + deadbolt on each meeting
#            stile, and a threshold (2026-10-26).
#   entry    a 6in leaf frame, a knob + deadbolt on the latch side, a threshold.
#   storm    likewise nothing.
#   screen   full leaf frame, a MID RAIL across the middle, and a GREY lever
#            handle on the latch stile (white only under kontext).
#
# DOOR_STYLE_EMPHASIS still describes the KONTEXT composite, which does get a
# leaf frame and a long vertical bar pull - it is right for that path and wrong
# for this one. That is why this is a second table rather than an edit.
#
# entry/storm carry no geometry, so for those the TEXT is the only thing telling
# the model what the door is. Worth knowing if a hinged door ever comes out wrong:
# there are no pixels backing it up.
#
# AFFIRMATIVE ONLY, same rule as DOOR_STYLE_EMPHASIS - never say what the door is
# NOT. Including "not a hinged entry door" once doubled that noun and the model
# painted hinged doors (2026-07-12).
# THE THRESHOLD IS IN THE COMPOSITE NOW, so the words may name it (2026-09-08).
# It is the one cue a window cannot have, and it is the cue this door needed:
# measured on 2e71aae7 the wall is seen almost edge-on, 0.84 px/in across
# against 3.2 px/in up, so the mullion between the door and the window beside it
# is THREE PIXELS -- and the model merged the two bays into one wide door three
# generations running. The threshold is HORIZONTAL, so it is not compressed:
# 54px wide at ~112 luma against a 217 cream kneewall. Words follow pixels here,
# never the other way round.
# Pulled out as a constant because it is CONDITIONAL on the composite, and the
# two sliding phrases both carry it. See _threshold_drawn().
_THRESHOLD_CLAUSE = ", sitting on a low dark threshold track across its floor"

GPT_DOOR_PHRASES = {
    "sliding": (
        "a sliding glass patio door, two full-height glass panels split by "
        "a central stile with a small dark C-shaped pull on the frame at the sliding panel's outer edge"
        + _THRESHOLD_CLAUSE
    ),
    # A door WITH a transom is a different phrase, not the same phrase plus a
    # note. "two full-height glass panels" is affirmatively wrong over a transom
    # — the door's glass stops at its head rail — and it arrives under "Pay very
    # close attention to the door", the highest-emphasis sentence in the whole
    # instruction. On a real tan job (2026-08-26) the model did exactly as told
    # and ran that door's glass to the top, deleting a transom the composite had
    # drawn correctly. The words have to match the pixels; here they argued with
    # them, and the words won.
    #
    # Keyed "<style>_t" and resolved in _door_styles, the same way screen doors
    # already key on their panel type — which is why screen_door_t was the one
    # entry in this table that mentioned a transom at all.
    "sliding_t": (
        "a sliding glass patio door, two glass panels split by a central "
        "stile with a small dark C-shaped pull on the frame at the sliding panel's outer edge"
        + _THRESHOLD_CLAUSE
        + ", under its own glass transom panel above the door's head rail, "
        "the same width as the door and framed off from the transoms beside "
        "it by the posts"
    ),
    # "spanning the full width" was read as the WALL's width (d1ad538b,
    # 2026-11-03): the door's transom and the fixed pane's beside it came back
    # as one long piece of glass with the post between them gone. The width is
    # now the door's, and the posts that bound it are named.
    # ...and that transom can be SOLID. `door_t` exposes a transom material
    # control (PANEL_TYPE_FEATURE_MAP) and scene.html draws it with lap courses
    # or a panel when unitMaterials[i].transom says "solid" -- so "a separate
    # glass transom panel" is the same false claim the kneewall clause was
    # making, in the same highest-emphasis sentence (swept 2026-09-18 after
    # a0729f07). Falling back to plain "sliding" is NOT the fix: that phrase
    # says "two FULL-HEIGHT glass panels", which is how a transom got deleted in
    # 2026-08-26. Derived from the _t phrase rather than written out, so the two
    # cannot drift, and _THRESHOLD_CLAUSE still strips out of it.
    # Two entry doors meeting in the middle (scene.html, 2026-10-26): each leaf
    # in its own thick frame, a round knob under a smaller deadbolt on each of
    # the two stiles where they meet, and the same threshold. Words follow pixels.
    "french": (
        "french double doors: two hinged glass doors in thick frames meeting at "
        "the centre, each with a dark round knob and a small deadbolt on the "
        "stile where they meet"
        + _THRESHOLD_CLAUSE
    ),
    # THE COMPOSITE DRAWS THESE NOW (2026-09-13), so the words may name them.
    # Both styles had no door-specific geometry at all, so scene.html drew a tall
    # glass rectangle and the model painted a tall glass rectangle — "it kinda
    # just looks like a long glass pane". They now get a LEVER (horizontal, the
    # axis a grazing view does not compress; a round knob is ~2in and would be
    # sub-pixel) and the same THRESHOLD the sliding door gets. Words follow
    # pixels, and the threshold clause is the shared constant so _threshold_drawn
    # strips it from these too on an all-door wall.
    # A round knob under a smaller deadbolt since 2026-10-20 (scene.html); it
    # said "lever" after the drawing had changed.
    "entry": (
        "a single hinged entry door with a dark round knob and a small deadbolt "
        "on the latch side"
        + _THRESHOLD_CLAUSE
    ),
    "storm": (
        "a storm door with a dark lever handle on the latch side"
        + _THRESHOLD_CLAUSE
    ),
    "screen_door": (
        "a hinged full-view screen door of insect mesh with a horizontal mid rail "
        "across the middle and a lever handle on the latch side"
    ),
    "screen_door_t": (
        "a hinged full-view screen door of insect mesh with a horizontal mid rail "
        "across the middle, a screen transom above, and a lever handle on the "
        "latch side"
    ),
}
GPT_DOOR_PHRASES["sliding_ts"] = GPT_DOOR_PHRASES["sliding_t"].replace(
    "its own glass transom panel", "its own solid panel"
)
assert GPT_DOOR_PHRASES["sliding_ts"] != GPT_DOOR_PHRASES["sliding_t"]


def _base_door_style(key: str) -> str:
    """The door STYLE behind a phrase key, with the transom variant removed.

    Exact, not a heuristic: `_t` and `_ts` are the only variant suffixes in
    GPT_DOOR_PHRASES, and the base they strip back to is required to be in the
    table before it is believed.
    """
    for suffix in ("_ts", "_t"):
        if key.endswith(suffix) and key[: -len(suffix)] in GPT_DOOR_PHRASES:
            return key[: -len(suffix)]
    return key


def _door_phrases(keys: list, threshold_drawn: bool) -> list:
    """One phrase per visible door STYLE, saying only what is true of all of
    the doors in that style.

    THE `and` JOIN COULD CONTRADICT ITSELF, and the config that does it is an
    ordinary one: a `door_t` on the front wall and a plain `door` on a side
    wall, both sliding, both in frame. _door_styles returned ["sliding_t",
    "sliding"] and the clause came out

        Pay very close attention to the 2 doors: they are a sliding glass
        patio door, two glass panels ... under a separate glass transom panel
        ... and a sliding glass patio door, two FULL-HEIGHT glass panels ...

    -- the same noun twice, the second description denying the first's transom,
    inside the highest-emphasis sentence of the instruction. That is the
    2026-08-26 transom deletion exactly, arriving through the join instead of
    through the phrase table, and it is why the `_t` variants were written in
    the first place: "full-height" is a claim about panel height and it is
    false about the door standing next to this one.

    So when one style is in view under more than one variant, neither
    variant's wording is true of both and the BASE phrase is used with
    "full-height " dropped -- what is left says nothing either door denies.
    Two genuinely different styles (a slider beside french doors) are two
    different objects and both are still named.

    Order is the order _door_styles found them, so the sentence does not
    reshuffle between renders of the same room.
    """
    seen, variants = [], {}
    for k in keys:
        base = _base_door_style(k)
        if base not in variants:
            seen.append(base)
            variants[base] = []
        variants[base].append(k)
    out = []
    for base in seen:
        vs = variants[base]
        phrase = (
            GPT_DOOR_PHRASES[vs[0]]
            if len(vs) == 1
            # The base phrase minus its one variant-specific claim. The transom
            # tail goes with it: a transom on one of these doors and not the
            # other is not a fact that can be stated about "the 2 doors", and
            # silence is this builder's answer everywhere else it cannot say
            # something true of every bay it is describing.
            else GPT_DOOR_PHRASES[base].replace("full-height ", "", 1)
        )
        out.append(
            phrase if threshold_drawn else phrase.replace(_THRESHOLD_CLAUSE, "", 1)
        )
    return out


def _solid_style_phrase(style: str) -> str:
    """Siding description for a solid transom / kneewall / gable-wing section.
    The style is structure-wide per feature (panel/vinyl/hardieboard)."""
    s = (style or "panel").lower()
    return {
        "vinyl": "white vinyl lap siding (closely spaced horizontal lap courses with shadow lines)",
        "hardieboard": "white painted fiber-cement hardieboard lap siding (wider horizontal board courses with shadow lines)",
    }.get(s, "smooth solid aluminum")


def _describe_panel(
    panel_type_id: str,
    materials: dict,
    split_transom: bool,
    split_kneewall: bool,
    transom_height_in: str,
    kneewall_height_in: str,
    door_style: str = "sliding",
) -> str:
    """
    Build a natural-language description of a single panel unit.

    transom_height_in / kneewall_height_in are already resolved
    (unit override || global default) before being passed here.
    """
    # Handle door types — style overrides the generic base description
    if panel_type_id in ("door", "door_t"):
        door_desc = DOOR_STYLE_DESCRIPTIONS.get(door_style, "door")
        if panel_type_id == "door_t":
            if transom_height_in:
                return f"{door_desc} with {transom_height_in}-inch transom above"
            return f"{door_desc} with transom above"
        return door_desc

    base = PANEL_TYPE_DESCRIPTIONS.get(panel_type_id, panel_type_id.replace("_", " "))

    has_transom  = "transom"  in panel_type_id or panel_type_id in (
        "sliding_door_t", "oper_tk", "fixed_tk", "fixed_transom"
    )
    has_kneewall = "kneewall" in panel_type_id or panel_type_id in (
        "oper_tk", "fixed_tk", "fixed_kneewall", "oper_kneewall"
    )

    details = []

    if has_transom:
        mat = (
            _solid_style_phrase(materials.get("transomSolidStyle"))
            if materials.get("transom") == "solid"
            else "glass"
        )
        h   = f" {transom_height_in}-inch" if transom_height_in else ""
        split_note = ", center-divided" if split_transom else ""
        details.append(f"{mat}{h} transom{split_note}")

    if has_kneewall:
        mat = (
            _solid_style_phrase(materials.get("kneewallSolidStyle"))
            if materials.get("kneewall") == "solid"
            else "glass"
        )
        h   = f" {kneewall_height_in}-inch" if kneewall_height_in else ""
        split_note = ", center-divided" if split_kneewall else ""
        details.append(f"{mat}{h} kneewall{split_note}")

    if details:
        return f"{base} with {' and '.join(details)}"
    return base


def _describe_gable_glass(
    gable: dict, wall_id: str, wall_height_ft: str, is_screen: bool = False,
    has_transom: bool = False,
) -> str:
    if not gable:
        return ""

    glass_type = gable.get("glassType", "uninsulated")
    count      = gable.get("count", 1)
    wall_h     = float(wall_height_ft) if wall_height_ft else 0

    # Sunrooms: units cap at door height, so extra wall height gives the gable a
    # flat-sided (trapezoidal) base. Screen units run full height — their gable
    # only gets flat sides when the wall's TRANSOM lives in it (2026-07-14).
    if is_screen:
        shape = "trapezoidal" if has_transom else "triangular"
    else:
        shape = "trapezoidal" if wall_h > 7 else "triangular"

    if is_screen:
        # The ScreenRoomBuilder calls this control "Gable Screen" / "Wing Screen".
        # Its non-solid value is screen mesh, not glazing.
        mat_label = "solid aluminum" if glass_type == "solid" else "charcoal insect screen mesh"
    else:
        mat_label = _solid_style_phrase(gable.get("solidStyle")) if glass_type == "solid" else (
            "G1 insulated glass" if glass_type == "g1" else "single-pane glass"
        )

    pane_str = f"exactly {count}-pane " if count > 1 else ""
    label    = "gable end" if wall_id == "B" else "wing end"

    return f"{pane_str}{mat_label} {shape} decorative {label} accent panel above wall panels, vertical end wall accent only"


def build_wall_description(wall_data: str, wall_combo: str = None) -> str:
    """
    Convert the wall builder JSON into natural language for FLUX.

    Accepts both old field names (widthFt/heightFt, transomHeightIn/kneewallHeightIn)
    and new field names (widthFt already converted on frontend, unitTransomHeights[]/
    unitKneewallHeights[] per-unit arrays, unitDoorStyles[] array).

    The frontend sends widthFt/heightFt as ceiling-ft strings and resolves
    per-unit heights before serialising to wallData.

    Only the RENDERED walls (per wall_combo) are described — a hidden wall is
    priced but not in the image, and describing it makes FLUX paint phantom
    walls/panels. That is TWO walls for an AB/BC pair and all THREE for "ABC",
    the 3-wall capture, where the renderer draws every wall.
    """
    if not wall_data:
        return ""

    try:
        walls = json.loads(wall_data)
    except (json.JSONDecodeError, TypeError):
        logger.warning("Could not parse wall_data JSON — skipping wall description")
        return ""

    if not walls:
        return ""

    combo = _resolve_combo(walls, wall_combo)
    position_labels = WALL_POSITION_BY_COMBO[combo]

    wall_descs = []
    door_keys = []  # door style/type keys for the end-of-clause emphasis

    for wall in walls:
        # Skip walls the camera can't see — they must not be painted.
        if wall.get("id") not in position_labels:
            continue
        wall_id        = wall.get("id", "?")
        # Frontend sends widthFt/heightFt (already ceiling-converted from inches)
        width_ft       = wall.get("widthFt", "")
        height_ft      = wall.get("heightFt", "")
        units          = wall.get("units", 1)
        panel_types    = wall.get("panelTypes", ["fixed_glass"])
        unit_materials = wall.get("unitMaterials", [])
        split_transom  = wall.get("splitTransom", False)
        split_kneewall = wall.get("splitKneewall", False)
        gable_glass    = wall.get("gableGlass")

        # Per-unit heights (new format — already resolved with defaults on frontend)
        unit_transom_heights  = wall.get("unitTransomHeights", [])
        unit_kneewall_heights = wall.get("unitKneewallHeights", [])
        unit_door_styles      = wall.get("unitDoorStyles", [])

        # Legacy fallback: single wall-level heights
        legacy_transom_h  = wall.get("transomHeightIn", "")
        legacy_kneewall_h = wall.get("kneewallHeightIn", "")

        position = position_labels.get(wall_id, f"Wall {wall_id}")

        dim_parts = []
        if width_ft:  dim_parts.append(f"{width_ft}ft wide")
        if height_ft: dim_parts.append(f"{height_ft}ft tall")
        dims = " by ".join(dim_parts)

        # Describe each unit
        unit_descs = []
        for i, pt_id in enumerate(panel_types):
            mats        = unit_materials[i] if i < len(unit_materials) else {}
            transom_h   = (unit_transom_heights[i] if i < len(unit_transom_heights) else "") or legacy_transom_h
            kneewall_h  = (unit_kneewall_heights[i] if i < len(unit_kneewall_heights) else "") or legacy_kneewall_h
            door_style  = unit_door_styles[i] if i < len(unit_door_styles) else "sliding"

            unit_descs.append(_describe_panel(
                pt_id, mats, split_transom, split_kneewall,
                transom_h, kneewall_h, door_style
            ))
            if pt_id in DOOR_PANEL_TYPES:
                door_keys.append(
                    pt_id if pt_id.startswith("screen_door") else door_style
                )

        # Deduplicate consecutive identical units
        condensed = []
        i = 0
        while i < len(unit_descs):
            count = 1
            while i + count < len(unit_descs) and unit_descs[i + count] == unit_descs[i]:
                count += 1
            prefix = f"{count}× " if count > 1 else ""
            condensed.append(f"{prefix}{unit_descs[i]}")
            i += count

        units_str = ", ".join(condensed)

        gable_str = ""
        if gable_glass:
            wall_is_screen = any(str(pt).startswith("screen") for pt in panel_types)
            gable_str = _describe_gable_glass(
                gable_glass, wall_id, height_ft, wall_is_screen,
                has_transom=any(_panel_has_transom(str(pt)) for pt in panel_types),
            )

        parts = [f"{position} (Wall {wall_id})"]
        if dims:
            parts.append(f"is {dims}")
        parts.append(f"with {units} panel unit{'s' if units > 1 else ''}: {units_str}")
        if gable_str:
            parts.append(f"and {gable_str}")

        wall_descs.append(" ".join(parts))

    if not wall_descs:
        return ""

    # Screen rooms must not be introduced as a "Sunroom" — the noun alone is enough
    # to pull FLUX back toward glass. Detect from the panel types rather than
    # threading wall_system down here.
    is_screen = any(
        str(pt).startswith("screen")
        for w in walls
        for pt in w.get("panelTypes", [])
    )
    lead = "Screened porch structure: " if is_screen else "Sunroom structure: "
    out = lead + ". ".join(wall_descs) + "."

    # Repeat the door once at the end — the per-unit mention gets diluted by the
    # surrounding panel list (TODO item 1). AFFIRMATIVE wording only, plus an
    # exact count so FLUX doesn't invent extra doors.
    if door_keys:
        n = len(door_keys)
        labels = [DOOR_STYLE_EMPHASIS.get(k, "a door") for k in door_keys]
        uniq = list(dict.fromkeys(labels))
        listing = uniq[0] if len(uniq) == 1 else "; ".join(labels)
        count_word = "exactly one door" if n == 1 else f"exactly {n} doors"
        out += f" The structure has {count_word}: {listing}."
    return out


# Board widths MUST match scene.html's lapCourseYs(): vinyl 4in, hardieboard 8in.
# The composite already draws the right course spacing AND a distinct colour per
# style (kneewallHex), but a generic "lap siding" instruction let the model copy
# the HOUSE's siding instead — narrow vinyl courses rendered over a hardieboard
# kneewall (user 2026-08-19). Naming the width in the text locks the pixels in.
_KONTEXT_SOLID_STYLE = {
    "vinyl": "narrow 4-inch horizontal vinyl lap courses",
    "hardieboard": "wide 8-inch horizontal fiber-cement hardieboard lap courses",
    "panel": "a smooth flat aluminum panel with no lap courses",
}

# An editing model needs the door TYPE named or it invents one. A sliding patio
# door in particular was coming back hallucinated (user 2026-08-19) because the
# instruction only said "glass door".
_KONTEXT_DOOR_STYLE = {
    "sliding": (
        "a sliding patio door: one fixed glass panel and one that slides across "
        "it on a track inside a single frame, meeting at the one vertical stile "
        "where it is drawn, with the pull handle on the sliding panel"
    ),
    "french": (
        "french double doors: two hinged full-height glass doors meeting at the "
        "centre with a pair of vertical handles"
    ),
    "entry": "a single hinged entry door with a glass lite and a lever handle",
    "storm": "a hinged storm door with a full glass lite",
    "screen": (
        "a hinged full-view screen door with a single horizontal mid rail and a "
        "lever handle"
    ),
}


def _kontext_config_details(
    wall_data: str, is_screen: bool = False, wall_combo: str = None
) -> tuple[str, str]:
    """(kneewall/transom material clause, door clause) read from the SAME config
    the composite is drawn from, so the text reinforces the pixels instead of
    competing with them. Empty strings when the feature isn't present — never
    describe a door or a solid kneewall that isn't there."""
    if not wall_data:
        return "", ""
    try:
        walls = json.loads(wall_data) or []
    except Exception:
        logger.warning("kontext: could not parse wall_data — skipping material detail")
        return "", ""

    knee_styles, transom_styles, door_styles = set(), set(), set()
    wing_kinds = set()
    # Walls that are ENTIRELY door. The model regularizes such a wall to match its
    # neighbours ("sunroom walls have kneewalls") because nothing WITHIN the wall
    # contradicts that prior — a door sitting beside a window on the same wall
    # survives, a wall that is only a door does not (user 2026-08-19/20, job 35:
    # wall C is a single 96in door_t next to four kneewall windows on wall B).
    # Naming the wall by its camera position is the one thing that contradicts it.
    all_door_walls = []
    combo = _resolve_combo(walls, wall_combo)
    for wall in walls:
        panel_types = wall.get("panelTypes", []) or []
        materials = wall.get("unitMaterials", []) or []
        doors = wall.get("unitDoorStyles", []) or []
        gable = wall.get("gableGlass")
        if gable:
            gt = str(gable.get("glassType") or "").lower()
            if gt == "solid":
                wing_kinds.add(("solid", (gable.get("solidStyle") or "panel").lower()))
            else:
                wing_kinds.add(("screen" if is_screen else "glass", ""))
        if panel_types and all("door" in str(pt) for pt in panel_types):
            pos = WALL_POSITION_BY_COMBO.get(combo, {}).get(wall.get("id"))
            if pos:
                all_door_walls.append(pos)

        for i, pt in enumerate(panel_types):
            mat = materials[i] if i < len(materials) else {}
            if mat.get("kneewall") == "solid":
                knee_styles.add((mat.get("kneewallSolidStyle") or "panel").lower())
            if mat.get("transom") == "solid":
                transom_styles.add((mat.get("transomSolidStyle") or "panel").lower())
            if "door" in str(pt) and i < len(doors) and doors[i]:
                door_styles.add(str(doors[i]).lower())

    parts = []
    for label, styles in (("kneewall", knee_styles), ("transom band", transom_styles)):
        for st in sorted(styles):
            phrase = _KONTEXT_SOLID_STYLE.get(st)
            if phrase:
                depth = (
                    ", each course casting a soft shadow line along its lower edge"
                ) if st in ("vinyl", "hardieboard") else ""
                parts.append(
                    f"the solid {label} is {phrase}, painted in a colour that "
                    f"complements the house{depth}"
                )
    material_detail = "; ".join(parts)

    door_bits = [
        f"the door drawn on the wall is {_KONTEXT_DOOR_STYLE[d]}"
        for d in sorted(door_styles)
        if d in _KONTEXT_DOOR_STYLE
    ]
    for pos in all_door_walls:
        door_bits.append(
            f"the {pos} is entirely that door across its full width, its glass "
            f"reaching the floor along the whole wall"
        )
    if door_styles:
        door_bits.append("the only door is the one drawn; every other opening is a window")
    door_detail = "; ".join(door_bits)

    # The gable/wing triangle above the walls was never described at all, so the
    # model defaulted to solid siding there — a screen room kept coming back with
    # a solid wing (user 2026-08-19). Name it explicitly.
    wing_bits = []
    for kind, style in sorted(wing_kinds):
        if kind == "screen":
            wing_bits.append(
                "the triangular wing/gable area above the walls is insect screen "
                "mesh exactly like the walls below it — not solid siding, not glass"
            )
        elif kind == "glass":
            wing_bits.append(
                "the gable above the walls is glass over its whole drawn shape, "
                "including the flat band across its base where it is drawn "
                "five-sided, with the framing divisions drawn there"
            )
        else:
            phrase = _KONTEXT_SOLID_STYLE.get(style, "a smooth flat panel")
            wing_bits.append(
                f"the triangular gable/wing area above the walls is solid and is {phrase}"
            )
    if wing_bits:
        material_detail = "; ".join(filter(None, [material_detail, *wing_bits]))

    return material_detail, door_detail


KNEEWALL_PANEL_TYPES = {
    "fixed_kneewall",
    "fixed_tk",
    "oper_kneewall",
    "oper_tk",
}


def _door_position_phrase(door_spots: list | None, noun: str = "sunroom") -> str:
    """Where the door sits across the picture, as one short phrase.

    `door_spots` comes from the RENDERER: [{"wall": "B", "t": 0.09}, ...] where t
    is 0 at the structure's leftmost drawn edge and 1 at its rightmost. Only
    doors on walls the camera can see are in the list.

    WHY THIS EXISTS. The instruction stated that a door exists and what style it
    is, never WHERE. That is free while the door is the obvious unit and it is
    not free otherwise. Session 2e71aae7: a 23ft front wall in four equal 69in
    bays with the door in bay 1, camera off the far right end. Projected into
    the composite the bays measure 59, 78, 108 and 159px, so the door is the
    smallest thing in the frame at 4.6% of the image width -- and the phrase
    called it "a WIDE sliding glass patio door". Every bay is the same 69in, so
    "wide" says nothing about the config, and read against the picture it points
    at bay 4. The render put the door mid-wall, repeatedly.

    Buckets, not a percentage. "at 9% from the left" is a number to be reasoned
    about; "at the far left end" is a place to look. Five is enough to name a
    bay on a four-bay wall and coarse enough to survive a few px of solve error.

    Empty string when the renderer did not report positions (an older renderer,
    a harness), so the clause degrades to exactly what it said before.
    """
    if not door_spots:
        return ""
    spots = [s for s in door_spots if isinstance(s, dict) and s.get("t") is not None]
    if not spots:
        return ""
    # More than one door: the COUNT is carried by the clause's opening (see
    # build_gpt_instruction). It used to append "There are 3 of them." after a
    # sentence that had just said "the door ... it is", which contradicted
    # itself on cff95258. Placing several doors was left to the composite, and
    # that failed on 2976bcf2 (two of four doors drawn as windows), so WHICH
    # bays they are is now one sentence (_doors_placed_phrase).
    if len(spots) > 1:
        return _doors_placed_phrase(spots, noun)

    spot = spots[0]
    t = float(spot["t"])
    # The NOUN is the caller's, not a hardcoded "sunroom". A screened porch's
    # instruction opens "photorealistic screened porch" and closes "Change ONLY
    # the drawn screened porch"; this sentence said "across the sunroom" in
    # between, which is a SECOND noun for the same object in a short
    # instruction -- the exact thing this builder refuses to do with wall names
    # ("the front wall" is a noun the model has to map onto the image, and
    # every time this project handed it one it drew one). The roof sentence's
    # own "sunroom" is left alone on purpose and says why in place: it is the
    # wording the measured A/B shipped with.
    where = (
        f"at the far left end of the {noun}"
        if t < 0.2
        else "left of centre"
        if t < 0.4
        else f"in the middle of the {noun}"
        if t <= 0.6
        else "right of centre"
        if t <= 0.8
        else f"at the far right end of the {noun}"
    )

    # ORDINAL FIRST, region second (2026-09-08). A region cannot separate bay 1
    # from bay 2, and that is the whole failure: on 2e71aae7 the instruction
    # said "at the far left end" and the model put the door in bay 2, which
    # satisfies it. Perspective makes the true bay the NARROWEST in the frame
    # while the model's prior wants a door at least as wide as a window, so
    # every ambiguity resolves one bay inwards.
    #
    # An index is exact, and it is a claim the model can check against its own
    # output instead of a place to look. The region is kept after it because the
    # two agree and reinforce: if the count is misread, "far left end" still
    # steers, and the ordinal never depends on the total being right.
    index, bays = spot.get("index"), spot.get("bays")
    if isinstance(index, int) and isinstance(bays, int) and 1 <= index <= bays:
        # "across the sunroom" lives INSIDE rank for all three, or the middle
        # case collides with its own count: "panel bay number 2 from the left,
        # of 4 across the sunroom" (shipped once, on 291abf0f).
        if index == 1:
            rank = f"the leftmost of the {bays} panel bays across the {noun}"
        elif index == bays:
            rank = f"the rightmost of the {bays} panel bays across the {noun}"
        else:
            rank = (
                f"panel bay {index} of the {bays} across the {noun}, "
                f"counting from the left"
            )
        # The rank already names the structure, so the region drops its own
        # copy rather than saying it twice in one sentence.
        return f"It is {rank}, {where.replace(' of the ' + noun, '')}. "
    # Older renderer or a harness: exactly what this said before.
    return f"It is {where}. "


def _doors_placed_phrase(spots: list, noun: str) -> str:
    """WHICH bays the doors are, when there are several (2976bcf2, 2026-12-16).

    With more than one door the instruction said how many and what they look
    like and never where, and on a wall of four sliding doors beside two
    operable windows the model turned two of the doors into windows: four
    doors to two windows, and the window sentence describes a door_t too
    (two sliding halves under a transom). The bays are known exactly
    (doorSpots' image-order `index`), so say them.

    Corner-relative when the doors fill one side of the outside corner
    exactly: the corner is a feature in the image, the same one the bay-grid
    sentence already counts from. Otherwise the bay numbers from the left.
    Nothing when every bay in view is a door (there is nothing to tell apart)
    or an index is missing (an older renderer: exactly what this said before).
    """
    idx = [s.get("index") for s in spots]
    bays = spots[0].get("bays")
    if not isinstance(bays, int) or not all(isinstance(i, int) and 1 <= i <= bays for i in idx):
        return ""
    idx = sorted(set(idx))
    if len(idx) != len(spots) or len(idx) >= bays:
        return ""
    n = len(idx)
    runs = spots[0].get("runs")
    if isinstance(runs, list) and len(runs) == 2 and all(isinstance(r, int) for r in runs):
        left = runs[0]
        if idx == list(range(1, left + 1)):
            return f"The {n} doors are the {n} bays to the left of the outside corner. "
        if idx == list(range(left + 1, bays + 1)):
            return f"The {n} doors are the {n} bays to the right of the outside corner. "
    nums = ", ".join(str(i) for i in idx[:-1]) + f" and {idx[-1]}"
    return f"The {n} doors are panel bays {nums} of the {bays} across the {noun}, counting from the left. "


def _door_floor_contrast(wall_data: str, visible_walls: list | None = None) -> str:
    """The cue that actually separates a door from its neighbours here.

    In the layout this exists for, every visible bay is 69in and carries a
    transom, so width and top rail say NOTHING. The one decisive difference is
    at the FLOOR: the door's glass runs down to it while every other bay stands
    on a solid kneewall, and the composite draws exactly that -- a single band
    whose left edge is the door's own stile.

    The model moved that edge one bay left and gave the door a kneewall it does
    not have (raw output, 2026-09-08). The instruction never connected the two
    facts: the kneewall clause and the door clause were separate sentences
    sharing nothing, so nothing said the door is where the band STOPS.

    Both halves are KNOWN VALUES from the config, which is the bar this
    instruction holds to. It is also affirmative in both directions: what the
    other bays have, and what the door has. Not "the door has no kneewall",
    which would put `kneewall` in the door's sentence, the move that doubled
    `hinged` and painted hinged doors in 2026-07.

    Emitted ONLY when it is literally true -- every visible non-door bay stands
    on a SOLID kneewall. A full-height fixed pane alongside makes "the only bay
    whose glass runs to the floor" false, and so does a GLASS kneewall, which is
    what this got wrong: it read the panel TYPE and never the MATERIAL, so on
    a0729f07 it asserted a solid band under bays that are glass to the floor and
    the model duly painted one (user, 2026-09-18). See _visible_bays.
    """
    bays = _visible_bays(wall_data, visible_walls)
    if not bays:
        return ""
    doors = [b for b in bays if "door" in b["type"]]
    if not doors:
        return ""
    subject = (
        "the door is the only bay whose glass"
        if len(doors) == 1
        else f"the {len(doors)} doors are the only bays whose glass"
    )
    # GLASS kneewalls, but ONLY where the one-pane window sentence fired
    # (dc5d8977, 2026-11-17): three door_t sliders beside one oper_tk. That
    # sentence describes "each window" as two sliding halves with a transom
    # over them, which is a sliding door_t exactly, so the model gave two of
    # the three doors a low panel. Nothing said the doors reach the floor.
    # Same fact as the solid case, with the windows' real material. Scoped to
    # that sentence so every other prompt stays byte-identical.
    if _all_kneewalls_glass(wall_data, visible_walls) and _kneewall_one_piece(
        wall_data, visible_walls
    ):
        return (
            f"Each window stands on its low glass panel, so {subject} "
            f"runs all the way down to the floor. "
        )
    standing = [b for b in bays if b["solid_kneewall"]]
    if not standing:
        return ""
    if len(doors) + len(standing) != len(bays):
        return ""  # something else also reaches the floor; the claim would be false
    return (
        f"Every other bay stands on a solid kneewall panel, so {subject} "
        f"runs all the way down to the floor. "
    )


def _door_width_phrase(door_spots: list | None) -> str:
    """The door's drawn WIDTH, which is the fact everything else missed.

    Measured on 2e71aae7 (2026-09-08), composite against raw model output:

        composite bays   58   74  102  140 px
        model's windows  51   56   71   96 px   <- perspective honoured
        model's door                      137 px   <- the widest bay's width

    The model reproduced the windows' foreshortening almost exactly. It did not
    fail to see the boundary, and it was not regularising the grid. It overrode
    the DOOR'S width with a prior about how wide a patio door ought to be, then
    swallowed the neighbouring bay to find the room. Three rounds of position,
    floor contrast and bay counting never mentioned width, so none of them could
    touch it.

    So: state the width, and state WHY it is that width. The reason is doing
    real work here. Without it the model is being told something that looks
    wrong -- a patio door narrower than the windows -- and its prior wins. With
    it, the narrowness has a cause the picture agrees with, and there is nothing
    left to correct.

    Only when the renderer says the door genuinely IS the narrowest bay, and
    only when it is narrow enough for the claim to mean something. A tie, or a
    door within a fifth of the widest bay, says nothing and is left out.
    """
    if not door_spots:
        return ""
    # ONE visible door only. "It is the narrowest bay in the whole picture"
    # follows a clause that has just said "the 3 doors are ...", so with several
    # doors the pronoun has no referent and the only reading available is that
    # they should ALL be that narrow (shipped on a0729f07, user 2026-09-18).
    # _door_position_phrase already withholds itself here for the same reason:
    # naming one of several bays in a sentence about all of them competes with
    # the image instead of pointing at it.
    if len([s for s in door_spots if isinstance(s, dict) and s.get("t") is not None]) > 1:
        return ""
    spot = next(
        (s for s in door_spots if isinstance(s, dict) and s.get("narrowest")), None
    )
    if not spot:
        return ""
    ratio = spot.get("widthRatio")
    if not isinstance(ratio, (int, float)) or not 0 < ratio < 0.8:
        return ""
    # Buckets, not the raw number: "37% of the widest" is a figure to reason
    # about, "about a third as wide" is a size to draw. Same reason the position
    # phrase buckets instead of quoting t.
    share = (
        "about a third as wide as the widest one"
        if ratio < 0.45
        else "about half as wide as the widest one"
        if ratio < 0.62
        else "clearly narrower than the widest one"
    )
    return (
        f"It is the narrowest bay in the whole picture, {share}, because it is "
        f"the farthest from the camera. Keep it that narrow. "
    )


def _bay_grid_phrase(door_spots: list | None) -> str:
    """The bay GRID, as counts either side of the outside corner.

    The model does not reuse the composite's grid, it rebuilds one -- and it
    rebuilds it wrong in a way no sentence about the door can reach. Once the
    ordinal put the door in the right bay (2e71aae7, 2026-09-08) the model drew
    that door about TWO bays wide, swallowed its neighbour, and started the
    kneewall a bay late. Both of the facts the instruction stated still held:
    six bays, door leftmost. Only the WIDTHS moved.

    Counts on each side of the corner do constrain it, because a double-width
    door leaves 3 bays where this says 4. It is a structural claim the model can
    check against its own output rather than a place to look.

    Uses the CORNER, never a wall name. The visible walls partition the picture
    and meet at exactly one corner, so "left of the corner" is something in the
    image; "the front wall" is a noun the model has to map onto the image, and
    every time this project handed it one of those it drew one.
    """
    if not door_spots:
        return ""
    runs = next(
        (s.get("runs") for s in door_spots if isinstance(s, dict) and s.get("runs")),
        None,
    )
    if not runs or not all(isinstance(n, int) and n > 0 for n in runs):
        return ""
    total = sum(runs)
    if len(runs) == 1:
        return f"There are {total} panel bays in view. "
    if len(runs) != 2:
        return ""  # more than one corner in frame is not a shape this draws
    left, right = runs
    return (
        f"There are {total} panel bays in view: {left} to the left of the "
        f"outside corner and {right} to the right of it. "
    )


def _threshold_drawn(wall_data: str, visible_walls: list | None = None) -> bool:
    """Did the composite actually draw a door threshold anywhere in view?

    MIRRORS scene.html's buildWall, and must keep mirroring it:

        const hasNonDoor = wall.units.some(
          (u) => !(u.panel_type || "").includes("door"),
        );

    The bar is a DISCRIMINATING cue -- a horizontal member the grazing angle
    cannot compress, and the one thing a window never has. On a wall where every
    bay is a door it discriminates nothing, and the bars butt into an unbroken
    dark line at ground level that the model reads as a plinth: measured on the
    2026-09-13 regenerate of fa592874, composite 14-21px at luma ~120 came back
    31-40px at luma 61-101. So scene.html skips it there, and these words have to
    go with it.

    That direction is the whole rule. GPT_DOOR_PHRASES was FORBIDDEN to name the
    threshold until the composite drew one (2026-09-08); the moment the composite
    stops drawing one, naming it is a phantom in the highest-emphasis sentence of
    the instruction -- "Pay very close attention to the door ... exactly as drawn
    in the composite" -- which is the shape that painted a door onto a wall with
    no pixels eight generations running (eaf356c5). Words follow pixels, in both
    directions.

    One boolean for the whole picture, not one per door: the phrase is shared by
    every door in the sentence, so the question is whether ANY visible wall that
    carries a door also carries a non-door. FAILS OPEN on unparseable input, to
    today's wording.
    """
    if not wall_data:
        return True
    try:
        walls = json.loads(wall_data) or []
    except Exception:
        return True
    for wall in walls:
        wid = wall.get("id") or wall.get("wall_id")
        if visible_walls is not None and wid is not None and wid not in visible_walls:
            continue
        panel_types = [str(pt or "") for pt in (wall.get("panelTypes", []) or [])]
        if not any("door" in pt for pt in panel_types):
            continue  # no door on this wall, so it says nothing about thresholds
        # Mirrors hasNonDoor in scene.html, EXISTING bay included.
        if any("door" not in pt and pt != "existing" for pt in panel_types):
            return True
    return False


def _door_styles(wall_data: str, visible_walls: list | None = None) -> list:
    """Distinct door styles the camera can actually SEE, in a stable order.

    Screen-door panel types carry their style in the PANEL TYPE rather than in
    unitDoorStyles, so they are read from there instead.

    VISIBILITY IS PART OF THE ANSWER (2026-09-03). This used to scan every wall
    in the config, including ones drawn facing away from the camera. The door
    clause it produces is the highest-emphasis sentence in the instruction --
    "Pay very close attention to the door ... exactly as drawn in the
    composite" -- so a door on a hidden wall is not a risk of a hallucination,
    it is an instruction to produce one: the model is told to look closely at
    something with zero pixels, and the only way to comply is to invent it.

    Measured on session eaf356c5: a 3-wall room, six units, the single door on
    wall C. The solved camera sits at x=-6.37 with wall C at x=12.00, so C faces
    away and is occluded by A and B. EIGHT generations in a row painted a door
    onto a wall that has none, while every earlier job -- door on a visible wall
    -- was fine. Eight for eight out of a stochastic model is the tell: it was
    not guessing, it was obeying.

     comes from the RENDERER, which is the only thing that knows
    what it drew (same contract as the resolved wall combo). None means an older
    renderer or a harness that does not report it, and then this behaves exactly
    as it did before -- every wall counts -- because describing a door that IS
    on screen still beats describing none.
    """
    out = []
    if not wall_data:
        return out
    try:
        walls = json.loads(wall_data) or []
    except Exception:
        logger.warning("gpt: could not parse wall_data - skipping door clause")
        return out
    for wall in walls:
        wid = wall.get("id") or wall.get("wall_id")
        if visible_walls is not None and wid is not None and wid not in visible_walls:
            continue
        panel_types = wall.get("panelTypes", []) or []
        styles = wall.get("unitDoorStyles", []) or []
        for i, pt in enumerate(panel_types):
            pt = str(pt)
            if "door" not in pt:
                continue
            if pt.startswith("screen_door"):
                key = pt
            else:
                style = (
                    str(styles[i]).lower()
                    if i < len(styles) and styles[i]
                    else "sliding"
                )
                # door_t needs the transom-aware wording. This used to collapse
                # door and door_t onto the same style key, so a sliding door with
                # a transom was described as two FULL-HEIGHT glass panels and the
                # model erased the transom. Falls back to the plain style where no
                # _t variant exists, so french/entry/storm keep today's wording.
                # The panel TYPE says a transom exists; unitMaterials says
                # whether it is glass or a solid panel, and server.js resolves a
                # missing one to "glass". Same split as _visible_bays.
                mats = wall.get("unitMaterials", []) or []
                t_mat = str(
                    (mats[i] if i < len(mats) else {}).get("transom") or "glass"
                ).lower()
                t_key = f"{style}_t" + ("s" if t_mat == "solid" else "")
                key = t_key if pt == "door_t" and t_key in GPT_DOOR_PHRASES else style
            if key in GPT_DOOR_PHRASES and key not in out:
                out.append(key)
    return out


def _num(v) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def _visible_bays(wall_data: str, visible_walls: list | None = None) -> list:
    """Every panel bay the camera can SEE, with its kneewall RESOLVED.

    A panel TYPE says a section EXISTS; the MATERIAL says what it is MADE OF,
    and those are two different facts. `oper_tk` is "operable window with a
    transom and a kneewall" -- and that kneewall is GLASS unless
    `unitMaterials[i].kneewall` says "solid".

    Two readers of this config tested the TYPE alone and called every one of
    them solid. On session a0729f07 (user, 2026-09-18) every kneewall was glass
    and the instruction said "keep the solid kneewall sections exactly the
    height and position they are drawn in the composite" -- about sections that
    are not drawn -- and then "Every other bay stands on a solid kneewall
    panel". The model did as it was told: it gave the one visible operable
    window a solid kneewall, and invented one under a door as well.

    Both callers go through here now, so a config cannot be solid to one of them
    and glass to the other. VISIBLE walls only, the rule this whole builder
    holds to: naming what has no pixels is an instruction to invent it.
    """
    if not wall_data:
        return []
    try:
        walls = json.loads(wall_data) or []
    except Exception:
        logger.warning("gpt: could not parse wall_data - skipping kneewall detail")
        return []
    bays = []
    for wall in walls:
        wid = wall.get("id")
        if visible_walls is not None and wid is not None and wid not in visible_walls:
            continue
        mats = wall.get("unitMaterials", []) or []
        t_hs = wall.get("unitTransomHeights", []) or []
        k_hs = wall.get("unitKneewallHeights", []) or []
        split_k = bool(wall.get("splitKneewall"))
        split_t = bool(wall.get("splitTransom"))
        for i, pt in enumerate(wall.get("panelTypes", []) or []):
            pt = str(pt)
            mat = mats[i] if i < len(mats) else {}
            # An EXISTING bay is the customer's own stone column or chimney,
            # kept from the photo -- not a panel. "Every bay" claims are about
            # what we build, and it would make every one of them false.
            if pt == "existing":
                continue
            bays.append(
                {
                    "type": pt,
                    "wall": wid,
                    # Does this bay have a kneewall SECTION at all, whatever it
                    # is made of. A door bay has none, which is the whole basis
                    # of the floor-contrast sentence.
                    "kneewall": pt in KNEEWALL_PANEL_TYPES,
                    # BOTH have to agree. A bay with no kneewall SECTION cannot
                    # have a solid one whatever its material says -- and the
                    # material alone is not a safe test either, because the
                    # frontend stamps the structure-wide solid STYLE onto every
                    # unit regardless (useConfigureState ~L2814).
                    "solid_kneewall": pt in KNEEWALL_PANEL_TYPES
                    and str(mat.get("kneewall") or "").lower() == "solid",
                    # What that solid band is MADE of. Structure-wide per
                    # feature, but read per bay so a claim about it can be
                    # scoped to the visible walls like everything else here.
                    "kneewall_style": str(
                        mat.get("kneewallSolidStyle") or "panel"
                    ).lower(),
                    # The wall's split toggles, as scene.html draws them: a
                    # centre mullion in each kneewall / transom band.
                    "split_kneewall": split_k and pt in KNEEWALL_PANEL_TYPES,
                    "transom": _panel_has_transom(pt),
                    "split_transom": split_t,
                    # For _transoms_line_up: the transom's height and the
                    # wall's, as the app resolved them (blank = the renderer's
                    # default, the same for every bay that has it).
                    "transom_h": _num(t_hs[i] if i < len(t_hs) else ""),
                    "kneewall_h": _num(k_hs[i] if i < len(k_hs) else ""),
                    "wall_h": _num(wall.get("heightIn")),
                }
            )
    return bays


def _has_solid_kneewall(wall_data: str, visible_walls: list | None = None) -> bool:
    """Is there a SOLID kneewall the camera can SEE? Gates the kneewall clause,
    so a glass-kneewall or kneewall-free job pays nothing for it."""
    return any(b["solid_kneewall"] for b in _visible_bays(wall_data, visible_walls))


def _all_kneewalls_glass(wall_data: str, visible_walls: list | None = None) -> bool:
    """Is every bay the camera can see standing on a GLASS kneewall?

    The mirror of _has_solid_kneewall, and the reason it exists is that saying
    nothing is not neutral. Session 47dc11d9 (user, 2026-09-19): four operable
    bays, every kneewall glass, the composite drew them correctly as glass over
    a rail -- and the instruction, correctly, said nothing about kneewalls at
    all, because _visible_bays had already stopped it calling them solid. The
    model painted a solid white skirt across all four anyway.

    So the a0729f07 fix was only half of it. Silence leaves the model's own
    prior -- a sunroom has a solid band at its base -- with nothing to correct
    it, which is the door-width and wing-panel pattern exactly: it is not
    missing the pixels, it is overriding them. Both of those were fixed by
    stating the fact the config knows, affirmatively, and so is this.

    Every visible NON-DOOR bay has to carry a glass kneewall. A fixed_glass
    bay mixed in has no low panel, so that mix falls back to silence.

    DOOR BAYS ARE SKIPPED, not counted against it (session 069494ca,
    2026-10-26): a door has no kneewall section, so requiring one of every bay
    sent every glass-kneewall room with a door in view down to
    _reaches_the_floor, whose "glass runs all the way down to the floor" told
    the model to delete the kneewall rails -- and it did, on all six bays. The
    caller words the sentence "every window" when a door is in view, so it is
    still never a claim about the doorway.
    """
    bays = [b for b in _visible_bays(wall_data, visible_walls) if "door" not in b["type"]]
    return bool(bays) and all(b["kneewall"] and not b["solid_kneewall"] for b in bays)


def _kneewall_one_piece(wall_data: str, visible_walls: list | None = None) -> bool:
    """Is every visible window a sliding window over an UNSPLIT glass kneewall?

    Session e940d1c9 (user, 2026-11-12): oper_tk windows, glass kneewalls, no
    splits. The composite drew each kneewall as one pane; the model ran the
    window's mid-width meeting stile straight down through it. The mirror of
    _transom_one_piece (5d4f7c79, where it ran the line UP), and the glass
    sentence it replaces said "the same as the glass above it" -- and the glass
    above is two panes split by that stile.

    Only when it is true of EVERY visible window: each non-door bay is an
    operable (it has the stile the sentence names), has a kneewall, and none is
    split. Callers have already checked _all_kneewalls_glass.
    """
    bays = [b for b in _visible_bays(wall_data, visible_walls) if "door" not in b["type"]]
    return bool(bays) and all(
        b["type"].startswith("oper") and b["kneewall"] and not b["split_kneewall"]
        for b in bays
    )


def _transoms_line_up(wall_data: str, visible_walls: list | None = None) -> bool:
    """Do the visible door transoms and window transoms end at one height?

    Session e940d1c9 V2 (user, 2026-11-12): the composite drew the door_t
    transoms ending level with the oper_tk transoms round the corner; the model
    made the doors taller and the transoms over them shorter. Nothing in the
    prompt gave the door a height, so the patio-door prior won.

    Only when it is TRUE BY CONSTRUCTION: at least one door AND one window with
    a transom in view, every one of them the same transom height, on walls of
    the same height. Glass rooms only -- a screen door's transom is the
    leftover above an 84in door and sits lower on purpose (2026-10-15).
    """
    seen = _visible_bays(wall_data, visible_walls)
    # EVERY door in view must have one: a plain door beside a door_t would make
    # "the transoms over the doors" false about it (and the door phrase drops
    # the word transom for that mix on purpose, see _door_phrases).
    if any("door" in b["type"] and not b["transom"] for b in seen):
        return False
    bays = [b for b in seen if b["transom"]]
    doors = [b for b in bays if "door" in b["type"]]
    if not doors or len(doors) == len(bays):
        return False
    if any(b["type"].startswith("screen") for b in bays):
        return False
    # buildPanel (scene.html) squeezes a window's transom AND kneewall to 25%
    # each when the two pass 70% of the panel, and a door (no kneewall) keeps
    # its typed transom -- the two would then NOT line up. 60% of the wall
    # leaves the frames' share as margin. Blank heights use the renderer's own
    # 18% / 22%, well under it.
    for b in bays:
        if b["kneewall"] and b["transom_h"] and b["kneewall_h"] and (
            b["transom_h"] + b["kneewall_h"] > 0.6 * b["wall_h"]
        ):
            return False
    return len({b["transom_h"] for b in bays}) == 1 and len({b["wall_h"] for b in bays}) == 1


def _door_in_view(wall_data: str, visible_walls: list | None = None) -> bool:
    return any("door" in b["type"] for b in _visible_bays(wall_data, visible_walls))


def _transom_one_piece(wall_data: str, visible_walls: list | None = None) -> bool:
    """Is there a visible window whose kneewall is split and whose transom is NOT?

    Session 5d4f7c79 (user, 2026-10-26): four oper_tk bays, split kneewall,
    unsplit transom. An operable window's meeting stile sits at mid-width, and
    the split kneewall's mullion sits at mid-width under it, so the composite
    draws one vertical line from the floor up to the transom rail. The model
    carried that line on through the transom on two of the four bays. The
    composite was right; nothing in the instruction said the transom is one
    piece, so the pattern won -- the door-width and glass-skirt shape again.
    Only then: a split transom, or no split kneewall under it, has no line to
    continue.
    """
    return any(
        b["split_kneewall"] and b["transom"] and not b["split_transom"]
        for b in _visible_bays(wall_data, visible_walls)
    )


def _screen_kneewall_drawn(screen_options: dict | None, visible_walls: list | None) -> bool:
    """Does a SCREEN room's structure-wide kneewall skirt reach any visible wall?

    Mirrors scene.html's railOnThisWall: enabled, and either no `walls` list
    (an older payload, meaning every wall) or this wall in it. That skirt is
    solid panel / vinyl / hardieboard, not mesh, and it lives in screenOptions
    rather than in wallData -- so a reader that only sees wallData cannot tell
    a screened porch that is mesh to the floor from one with a knee-high band
    across it. FAILS CLOSED, to "a skirt may be drawn": the claim it gates is
    that nothing solid reaches the floor, and that is the claim that must not
    be made on a guess.
    """
    if not isinstance(screen_options, dict):
        return True
    kn = screen_options.get("kneewall")
    if not isinstance(kn, dict) or not kn.get("enabled"):
        return False
    walls = kn.get("walls")
    if not isinstance(walls, list):
        return True  # no list = every wall, same as the renderer
    if visible_walls is None:
        return bool(walls)
    return any(w in visible_walls for w in walls)


def _reaches_the_floor(
    wall_data: str,
    visible_walls: list | None = None,
    screen_options: dict | None = None,
) -> bool:
    """Does every visible bay run all the way to the floor in its own material?

    The mirror of _has_solid_kneewall over a WIDER set than
    _all_kneewalls_glass, which requires every bay to own a kneewall SECTION
    and so is silent on the rooms with no kneewall anywhere: a wall of
    fixed_glass, or of fixed_transom, is floor-to-ceiling glazing and gets no
    sentence at all today.

    Silence is not neutral here -- that is the whole lesson of 47dc11d9, where
    four correctly-drawn GLASS kneewalls came back as a solid white skirt
    because the model's prior (a sunroom has a solid band at its base) had
    nothing to correct it. A room with no kneewall at all faces the same prior
    with even less in the picture arguing back: there is not even a rail whose
    material could be read the right way.

    True only when NOTHING solid stands at the floor anywhere in view. A door
    bay counts -- its glass does reach the floor, which is exactly what
    _door_floor_contrast already says about it -- but a solid_panel bay does
    not, and neither does a screen room's structure-wide kneewall skirt.
    """
    bays = _visible_bays(wall_data, visible_walls)
    if not bays:
        return False
    # A kneewall bay, even a GLASS one, does not have glass to the floor: it
    # has a low panel under a rail. Claiming otherwise deleted every kneewall
    # rail on 069494ca (2026-10-26). Those rooms get the "low panel" sentence.
    if any(b["kneewall"] or "solid" in b["type"] for b in bays):
        return False
    # Only a SCREEN wall can carry the screenOptions skirt, so only a screen
    # room pays for that check -- a glass room never sends screen_options at
    # all and must not be failed closed by its absence.
    if any(b["type"].startswith("screen") for b in bays):
        return not _screen_kneewall_drawn(screen_options, visible_walls)
    return True


def _solid_kneewall_phrase(wall_data: str, visible_walls: list | None = None) -> str:
    """What the visible solid kneewall band is MADE of, when they all agree.

    The band is drawn with real lap courses (scene.html's lapSkirtMat) and had
    no textual anchor at all -- the instruction said only "keep the solid
    kneewall sections exactly the height and position they are drawn", which
    is about geometry and says nothing about the surface. That is the wing
    clause's situation exactly before 2026-09-17, and the wing came back
    SOLID-panel-flat on a real generation whose composite drew it correctly:
    the model is not missing the pixels, it is overriding them with a prior.
    The courses are the weaker signal of the two, because the band is seen at
    a grazing angle and one 8in course maps to a handful of screen pixels (see
    the LAP_SHADE note in CLAUDE.md, where the band measured DEAD FLAT before
    the texture was retuned).

    "panel" earns NOTHING, and that exclusion is the point rather than an
    omission: it is the system's own insulated aluminium, always white
    (scene.html kneewallHex), with no courses to describe and nothing to match
    -- this is the rule the deleted siding clause got wrong when it asked the
    model to pull "the siding" towards the house's colour.

    VISIBLE walls only, and only when every visible solid band agrees. A mixed
    room would need a wall NAME, which this builder never gives out, so mixed
    falls back to silence.
    """
    styles = {
        b["kneewall_style"]
        for b in _visible_bays(wall_data, visible_walls)
        if b["solid_kneewall"]
    }
    if len(styles) != 1:
        return ""
    style = styles.pop()
    if style not in ("vinyl", "hardieboard"):
        return ""
    return f"They are {_solid_style_phrase(style)}. "


def _mixed_kneewall_phrase(
    wall_data: str, visible_walls: list | None = None, door_spots: list | None = None
) -> str:
    """Which windows stand on the solid band and which on glass, when BOTH are
    in view (6520cec8, 2026-12-01).

    Wall B's two operables had GLASS kneewalls and wall C's one operable a
    SOLID hardieboard one. The kneewall clause said "keep the solid kneewall
    sections ... They are hardieboard lap siding" and named no bay, so the
    model put siding under all three windows. Every config before this was
    all-solid or all-glass in view, where "the solid sections" has only one
    reading.

    Located by the OUTSIDE CORNER, the same feature the bay-grid sentence
    uses, never by wall name: when every visible wall is one material and the
    door spots say which side of the corner a wall is on. Otherwise counts
    only. Silent unless both materials are on screen, so every other prompt is
    byte-identical.
    """
    bays = [b for b in _visible_bays(wall_data, visible_walls) if b["kneewall"]]
    solid = [b for b in bays if b["solid_kneewall"]]
    glass = [b for b in bays if not b["solid_kneewall"]]
    if not solid or not glass:
        return ""

    def win(n):
        return "window" if n == 1 else f"{n} windows"

    # Which side of the corner each visible wall is on, from a door spot's
    # 1-based picture index against the corner split.
    side = {}
    for s in door_spots or []:
        if not isinstance(s, dict):
            continue
        runs, idx = s.get("runs"), s.get("index")
        if isinstance(runs, list) and len(runs) == 2 and isinstance(idx, int):
            side[s.get("wall")] = "left" if idx <= runs[0] else "right"
    walls = {b["wall"] for b in bays}
    if len(walls) == 2 and len(set(side.values())) == 1 and len(side) == 1:
        known, where = next(iter(side.items()))
        other = (walls - {known}).pop()
        side[other] = "right" if where == "left" else "left"
    solid_sides = {side.get(b["wall"]) for b in solid}
    glass_sides = {side.get(b["wall"]) for b in glass}
    if (
        len(solid_sides) == 1
        and len(glass_sides) == 1
        and None not in solid_sides | glass_sides
        and solid_sides != glass_sides
    ):
        s_side, g_side = solid_sides.pop(), glass_sides.pop()
        s_n, g_n = len(solid), len(glass)
        return (
            f"The solid kneewall is only under the {'window' if s_n == 1 else 'windows'} "
            f"{s_side} of the outside corner; "
            f"{'the window' if g_n == 1 else 'each window'} {g_side} of it "
            f"has a glass low panel, like the glass above it. "
        )
    return (
        f"Only {len(solid)} of the {len(bays)} windows "
        f"{'stands' if len(solid) == 1 else 'stand'} on a solid kneewall. "
        f"The low panel under the other {win(len(glass))} is glass, the same "
        f"as the glass above it. "
    )


# Which walls carry a gable/wing accent, by roof style. A GABLE puts the
# triangle on the front wall (B); a STUDIO's shed slope leaves it on the SIDE
# walls (A and C). Mirrors scene.html's own gating — buildWall takes `isGable`
# for the front slot and `hasWing` for the side slots, and only those draw one.
_WING_WALLS = {"gable": ("B",), "studio": ("A", "C")}


def _wing_phrase(
    wall_data: str,
    visible_walls: list | None,
    is_screen: bool,
    roof_style: str,
    include_gable_wings: bool | None = None,
) -> str:
    """ONE affirmative sentence naming what the end accent panel is MADE OF.

    The accent above the wall panels — the gable triangle on a gable roof, the
    wing under the shed slope on a studio — had no textual anchor at all on a
    walled room. Only the patio cover's wings and gable were ever described.
    CLAUDE.md parked adding one deliberately: it was suspected to be collateral
    damage from the roof clause, and a wing sentence costs characters in a
    pipeline where the long variant lost a measured A/B.

    It is not collateral damage. A screen room's wings came back SOLID on a real
    generation (user, 2026-09-17) whose instruction — quoted in full — says
    nothing about them at any point. The composite draws them correctly:
    buildWing fills the shape with screenMat, a dark unlit mesh, quite distinct
    from the lap-coursed panel a solid wing gets. So the model is not missing
    the pixels, it is overriding them with a prior about what sits under a porch
    roof. That is the door-width pattern exactly, and the fix there was the same:
    state the FACT the config knows, and the prior has nothing left to correct.

    Every rule this file already follows:

    - KNOWN VALUE, never perception. The material comes from the config's
      gableGlass.glassType, not from asking the model to look at anything.
    - AFFIRMATIVE. It says what the panel IS. "not a solid panel" would put
      `solid panel` in the sentence, which is how this project painted hinged
      doors over sliding ones (2026-07-12) and deleted a transom (2026-08-26).
    - VISIBLE WALLS ONLY. A wing on a wall facing away from the camera has no
      pixels, and naming what has no pixels is an instruction to invent it —
      eight straight renders put a door on a hidden wall before _door_styles
      learned this.
    - NO SHAPE WORD. Whether it is a triangle or a trapezoid depends on the
      transom, the composite already carries it, and a noun the model has to map
      onto the image is one it may decide to draw instead.

    Emitted only when every visible wing AGREES on its material. A mixed room
    would need either a wall name (forbidden — the visible walls partition the
    picture and a name is a noun to map) or a clause per side (length, in the
    highest-cost place to spend it). Mixed falls back to silence, which is
    exactly today's behaviour and no worse.
    """
    if not wall_data:
        return ""
    try:
        walls = json.loads(wall_data) or []
    except Exception:
        logger.warning("gpt: could not parse wall_data - skipping wing clause")
        return ""
    # UNDER AN EXISTING ROOF the carriers are the walls given a gable or wing
    # panel, and only with "Add gable or wing" on (2026-12-15, e1fd1d7e: a
    # SOLID gable drawn solid in the composite came back GLASS, because this
    # clause had no entry for under_existing and said nothing). Step 5's
    # shape switch clears the panels a shape does not carry, so a set
    # gableGlass is the carrier.
    if roof_style == "under_existing":
        carriers = (
            tuple(w.get("id") or w.get("wall_id") for w in walls if w.get("gableGlass"))
            if include_gable_wings
            else ()
        )
    else:
        carriers = _WING_WALLS.get(roof_style or "")
    if not carriers:
        return ""

    mats = set()
    solid_styles = set()
    for wall in walls:
        wid = wall.get("id") or wall.get("wall_id")
        if wid not in carriers:
            continue
        if visible_walls is not None and wid is not None and wid not in visible_walls:
            continue
        gable = wall.get("gableGlass")
        if not gable:
            continue
        glass_type = (gable.get("glassType") or "uninsulated").lower()
        if glass_type == "solid":
            # The solid styles already have measured wording in the long prompt;
            # reuse it rather than inventing a second vocabulary for the same
            # material. Panel is the system's own white aluminium.
            mats.add(_solid_style_phrase(gable.get("solidStyle")) or "solid panel")
            solid_styles.add((gable.get("solidStyle") or "panel").lower())
        elif is_screen:
            # ScreenRoomBuilder calls this control "Gable Screen"/"Wing Screen"
            # and its non-solid value is mesh, not glazing — the same
            # distinction _describe_gable_glass makes for the long prompt.
            mats.add("charcoal insect screen, the same as the walls below it")
        else:
            # A GLASS wing earns NO sentence (user, 2026-11-05, cb14c8bc).
            # Glass is what the composite shows and what the model draws
            # unprompted, so the sentence carried no fact -- and "the accent
            # panel above the wall panels is glass" reads as a transom row: a
            # studio's front wall of full-height doors came back with one.
            return ""

    if len(mats) != 1:
        return ""
    mat = mats.pop()
    if not solid_styles:
        return f"The accent panel above the wall panels is {mat}. "
    # A SOLID accent is OPAQUE, and when the walls below carry solid panels of
    # the same style it is that same material (2026-12-15, e1fd1d7e: "smooth
    # solid aluminum" with mullions across it came back as frosted glass next
    # to a solid white kneewall and transom). Only when those panels are in
    # view, so the sentence points at pixels that exist.
    style = solid_styles.pop()
    if _visible_solid_style(walls, visible_walls, style):
        return (
            f"The accent panel above the wall panels is {mat}: opaque, the same "
            "solid material as the solid panels below it. "
        )
    return f"The accent panel above the wall panels is {mat}, opaque. "


def _visible_solid_style(walls: list, visible_walls: list | None, style: str) -> bool:
    """A solid kneewall or transom of this style on a wall the camera sees."""
    for wall in walls:
        wid = wall.get("id") or wall.get("wall_id")
        if visible_walls is not None and wid is not None and wid not in visible_walls:
            continue
        mats = wall.get("unitMaterials", []) or []
        for i, pt in enumerate(wall.get("panelTypes", []) or []):
            m = mats[i] if i < len(mats) else {}
            if (
                str(pt) in KNEEWALL_PANEL_TYPES
                and str(m.get("kneewall") or "").lower() == "solid"
                and str(m.get("kneewallSolidStyle") or "panel").lower() == style
            ):
                return True
            if (
                _panel_has_transom(str(pt))
                and str(m.get("transom") or "").lower() == "solid"
                and str(m.get("transomSolidStyle") or "panel").lower() == style
            ):
                return True
    return False


def _cover_posts_phrase(cover_posts, is_gable, gable_solid):
    """(posts noun phrase, centre-post sentence) for a patio cover.

    THE COUNT IS A KNOWN VALUE, and without it the model draws its prior
    (user, 2026-10-07, session e4f77f4d): a 12x12 gable cover with six posts
    in view came back with four -- one at each corner -- and the centre post
    under the peak cut down to a king-post stub above the beam, a truss the
    model has seen on a thousand porches. The raw gptout- output shows it, so
    it is the model, not the re-lock. The instruction said only "slim solid
    posts at the front", which is not even where a gable's posts stand.

    Same fix as the door WIDTH (2026-09-08): state the fact the config knows,
    affirmatively, and the prior has nothing to correct. The count is the
    posts the camera SEES (coverPostsInView, scene.html), never the config's
    total -- a post hidden behind another one is not in the composite, and
    naming it is an instruction to paint it.

    The centre post gets its own sentence because it is the one the model
    shortened: it carries on as the king post to the peak on an OPEN gable,
    so it reads as one member ground to peak. A SOLID gable has no king post
    (the panel covers it), so there it only stands under the peak.

    None or a missing count returns (None, "") and the caller keeps its old
    wording, except that a GABLE no longer says "at the front".
    """
    n = (cover_posts or {}).get("inView")
    if not isinstance(n, int) or isinstance(n, bool) or n < 1:
        return None, ""
    noun = f"{n} slim solid posts" if n > 1 else "one slim solid post"
    centre = ""
    if is_gable and cover_posts.get("centreInView"):
        centre = (
            "One stands in the middle of the gable end, directly under the peak. "
            if gable_solid else
            "One stands in the middle of the gable end and runs from the ground "
            "straight up to the peak. "
        )
    return noun, centre


# SIDING MATCH (being tested, not live; CLAUDE.md "SIDING MATCH"). When the
# rep tapped the house's siding, every wall in wallData carries `sidingHex` and
# the composite draws the siding in it. The siding phrases say WHITE, which
# would fight those pixels, so the colour's NAME replaces the word. A known
# value from the rep's tap, never something the model is asked to judge: that
# is the shape the deleted "match the house unless brick" clause failed on.
# Common siding colours, sRGB. Measured against 10 paid renders 2026-10-27.
# The WARM NEUTRALS carry their undertone in words (user, 2026-10-30,
# session 12c9653c). Without them a greige house (#A9A599, Lab b +6.7) was
# nearest to plain "grey" and gpt-image-2 painted a cool BLUE-grey kneewall
# beside tan-grey siding. Greige/taupe is the commonest siding colour there
# is, so the gloss in brackets is part of the name the model reads.
SIDING_NAMES = {
    "white": "#F2F2EE", "cream": "#EDE3C8", "almond": "#D9CBB0",
    "beige": "#D2C5AB", "tan": "#C8B08A", "khaki": "#B7AB8D", "clay": "#B3A38A",
    "light greige (a pale warm grey-beige)": "#C9C4B7",
    "greige (a warm grey-beige)": "#A8A396",
    "taupe (a warm brown-grey)": "#8B8276",
    "dark taupe (a deep warm brown-grey)": "#665E55",
    "light grey": "#C8CACA",
    "grey": "#9A9E9F", "dark grey": "#6C7073", "charcoal": "#4F5355",
    "blue-grey": "#8E9CA6", "navy blue": "#34425A",
    "slate blue": "#6D7F91", "light blue": "#A9BFCF", "sage green": "#A3AE94",
    "olive green": "#787759", "green": "#6F7F62", "dark green": "#46523F",
    "pale yellow": "#ECE2B6", "yellow": "#E6D48F", "brown": "#7A5E45",
    "dark brown": "#4E3B2C", "barn red": "#8E3B2E", "brick red": "#9C5240",
}


def _hex_lab(h: str) -> tuple:
    def lin(c):
        c /= 255
        return ((c + 0.055) / 1.055) ** 2.4 if c > 0.04045 else c / 12.92

    r, g, b = (lin(int(h[i:i + 2], 16)) for i in (1, 3, 5))
    def f(t):
        return t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116

    x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047)
    y = f(r * 0.2126 + g * 0.7152 + b * 0.0722)
    z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883)
    return (116 * y - 16, 500 * (x - y), 200 * (y - z))


def siding_name(hex_: str) -> str:
    """The nearest common siding colour to `hex_`, in Lab."""
    lab = _hex_lab(hex_)
    n = min(SIDING_NAMES, key=lambda n: sum(
        (p - q) ** 2 for p, q in zip(_hex_lab(SIDING_NAMES[n]), lab)))
    # gpt-image-2 paints a named dark grey darker than the tap (5e2517df: the
    # composite landed at ΔE 0.8, the render well below it), so say one step
    # lighter. The other names matched in the paid run and are left alone.
    return {"dark grey": "grey"}.get(n, n)


def _siding_hex(wall_data: str) -> str | None:
    try:
        walls = json.loads(wall_data or "[]")
    except Exception:
        return None
    for w in walls if isinstance(walls, list) else []:
        h = w.get("sidingHex") if isinstance(w, dict) else None
        if isinstance(h, str) and len(h) == 7 and h.startswith("#"):
            try:
                int(h[1:], 16)
                return h
            except ValueError:
                pass
    return None


# Said once, after the sections are named, before "Change ONLY" (user,
# 2026-11-06: renders drifted off the house's siding, e.g. a sage-greige house
# got a tan-greige kneewall). The rep matched the colour, so the house HAS
# siding: no "unless brick" condition, which is what sank the August clause
# (it bled brick colour onto the glass). It names only the sections this
# instruction already describes as siding, and the named colour stays: that
# carried 7 of 8 houses in the paid run; this backs it up.
# A matched siding colour (the rep confirmed the house has siding): the model is
# told to COPY the house's siding, not given a colour name or a material (user,
# 2026-11-06). A name drifted it ("greige (a warm grey-beige)" came back beige
# on 6724f789) and "hardieboard"/"vinyl" draws our generic board, while the
# touch-ups that worked just said to match the house. match_siding
# (replicate_service) still pulls the colour onto the tap after the render.
COPY_HOUSE = ("the same lap siding as the house wall right beside the sunroom: copy "
              "the house's siding exactly, the same colour, the same board height and "
              "the same shadow lines")
_KNEE_COPY = (f"They are {COPY_HOUSE}, so the kneewall looks like it was sided at "
              "the same time as the house. ")
_ACCENT_COPY = f"The accent panel above the wall panels is {COPY_HOUSE}. "


def _name_siding(wall_data: str, instruction: str) -> str:
    if not _siding_hex(wall_data):
        return instruction
    out = instruction
    for style in ("vinyl", "hardieboard"):
        phrase = _solid_style_phrase(style)
        out = out.replace(f"They are {phrase}. ", _KNEE_COPY)
        # The whole accent sentence, whatever follows the material (",
        # opaque", ": opaque, the same solid material ..."): a matched siding
        # copies the house, and a leftover half-sentence would contradict it.
        out = re.sub(
            re.escape(f"The accent panel above the wall panels is {phrase}") + r"[^.]*\. ",
            lambda _m: _ACCENT_COPY,
            out,
        )
    return out


def _under_phrase(wall_data, roof_only_opts: dict, roof_style: str, noun: str) -> str:
    """What the room stands on (user, 2026-11-24): the new deck the composite
    drew, or, for a new build with none, a base that meets the ground. Rooms came
    back hovering because nothing in the picture or the words said what is
    underneath. Known values only: the deck, or the rep's own concrete/existing
    deck rows, ride on the walls (useConfigureState deckForBackend).
    """
    try:
        walls = json.loads(wall_data) if isinstance(wall_data, str) else (wall_data or [])
    except ValueError:
        walls = []
    walls = [w for w in walls if isinstance(w, dict)] if isinstance(walls, list) else []
    deck = (roof_only_opts or {}).get("deck") or next(
        (w["deck"] for w in walls if w.get("deck")), None
    )
    if isinstance(deck, dict):
        out = (
            f"The {noun} stands on a new wood deck frame drawn below its floor, "
            "reaching all the way down to the ground"
        )
        if deck.get("lattice"):
            mat = "white vinyl" if deck["lattice"] == "vinyl" else "natural wood"
            out += f", closed in with {mat} diagonal lattice skirting. "
        elif deck.get("skirting") in ("horizontal", "vertical"):
            out += f", closed in with {deck['skirting']} vinyl siding. "
        else:
            out += ", on square pressure-treated wood posts"
            if deck.get("brace"):
                out += ", and the front posts have Y-shaped wood braces at the top"
            out += ". "
        if deck.get("skirtBoard"):
            out += "A smooth one foot trim board runs around the deck right under the walls. "
        return out
    # An under-existing room, a cover and a one-wall nook (its porch is already
    # there) stand on what the photo already shows.
    if roof_style not in ("studio", "gable") or len(walls) == 1:
        return ""
    kind = next((w["foundation"] for w in walls if w.get("foundation")), None)
    if kind == "existing_deck":
        return (
            f"The base of the {noun} rests flush on the existing deck floor all "
            "the way along, with a soft contact shadow where they touch. "
        )
    return (
        f"The base of the {noun} rests on a {'new concrete slab' if kind == 'slab' else 'thin concrete foundation'} "
        "set flush into the ground all the way along, with a soft contact shadow "
        "where they meet. "
    )


def build_gpt_instruction(
    wall_system: str = "",
    wall_color: str = "white",
    wall_data: str = "",
    roof_style: str = "",
    # The cover's own options, already validated by tasks.py. Only the solid
    # wing / solid gable flags are read here — everything else in the blob is
    # geometry the composite already carries.
    roof_only_opts: dict | None = None,
    roof_visible: bool | None = None,
    # Wall ids the camera can SEE, from the renderer. None = describe every
    # wall, which is what this did before and is right for a caller that cannot
    # know (a harness, an older renderer).
    visible_walls: list | None = None,
    # [{"wall": "B", "t": 0.09}] from the renderer -- where each visible door
    # sits across the picture. See _door_position_phrase.
    door_spots: list | None = None,
    # A SCREEN room's structure-wide kneewall / chairrail / handrail. Only the
    # kneewall is read, and only to answer whether a solid skirt is drawn at
    # the floor: that band lives here rather than in wallData, so without it a
    # screened porch that is mesh to the ground is indistinguishable from one
    # with a knee-high panel across it. None fails CLOSED (see
    # _screen_kneewall_drawn).
    screen_options: dict | None = None,
    # ROOF ONLY: {"inView": 6, "centreInView": True} from the renderer -- the
    # posts the camera can see. None (older renderer, harness) keeps the old
    # wording with no count. See _cover_posts_phrase.
    cover_posts: dict | None = None,
    # Under an existing roof: "Add gable or wing" is on. None/False = walls
    # only, and no gable/wing sentence.
    include_gable_wings: bool | None = None,
    **_ignored,
) -> str:
    """SHORT edit instruction for the gpt-image models (FLUX_REPAINT_MODE=gpt).

    Deliberately a fraction of build_kontext_instruction's length. That one grew
    to ~1900 chars of prohibitions from arguing FLUX Kontext out of things it kept
    getting wrong; handed to a model that follows instructions literally it
    competes with the image for attention, and it measurably lost a head-to-head
    against this wording on the same composite (user 2026-08-20). The config is in
    the pixels — say "copy this, make it real" and get out of the way.

    The scope sentence is the one addition to the user's own prompt: without it
    the model repaints the yard and sky too. The pipeline masks that back to the
    real photo anyway, but a model that is not trying to change the surroundings
    leaves the mask less to clean up at the structure's edge.

    TWO clauses were added 2026-08-22, on request, taking it ~270 -> ~310/430
    chars (still a fraction of the Kontext one):

    - FRAME COLOUR. It said nothing about colour before, so the model took it
      entirely from the pixels — and repainted a mid-grey tan composite CHARCOAL.
      The word comes from _frame_color_word()'s measured ladder, not a fresh
      guess.
    - SIDING. Only when the config actually uses vinyl or hardieboard, so a
      panel-only job pays nothing for it. "panel" never gets this clause: it is
      the system's own always-white aluminium panel, not siding.

    SIDING CLAUSE, DELETED 2026-08-23 AND NEVER REPLACED IN FULL. The paragraph
    below describes the wording that was WRITTEN as its replacement; what
    actually shipped was the deletion, and _siding_materials sat unreferenced
    for the best part of a month while this docstring claimed otherwise. Two
    narrow clauses do that job now, each scoped to ONE region and neither
    mentioning the house: _wing_phrase for the gable/wing accent (2026-09-17)
    and _solid_kneewall_phrase for the kneewall band (2026-09-19). A transom
    drawn in vinyl is still unnamed, and that is the remaining hole.

    Why the original was wrong — it said "give it the same colour as the
    house's siding, unless the house is brick", and a real brick job proved it
    wrong twice over:

      1. It asked the model to PERCEIVE (what is the house made of?), JUDGE (is
         that brick?) and then apply a CONDITIONAL colour change. Perception +
         condition + negation is the worst possible shape for this model's
         adherence, and the previous version of this docstring already called it
         out as the first thing to suspect. It was.
      2. A colour instruction does not respect region boundaries. To recolour
         "the siding" the model must first segment the siding out of the
         composite, and it does not do that reliably — on the brick test it
         pulled the gable glass and transom glass to the siding colour too.

    It also contradicted the product: the real install photos show a brick house
    with the sunroom in Champion's OWN tan lap siding. Nobody matches brick.

    The replacement rule, which the two per-region clauses now follow: it is a
    PRESERVE instruction, not a change instruction. Name the material, so the
    boards read as lap siding rather than a flat panel, and say nothing at all
    about the house. The frame-colour clause above is safe for the same reason
    — it states a KNOWN value from the config instead of asking the model to
    derive one from the photo.

    If matching the house is wanted for real, the fix is a siding COLOUR in the
    configurator (the rep is standing at the house and can see it), stated here
    the same way the frame colour is, and drawn into the composite so the pixels
    and the text agree. Until that field exists, the rep's own follow-up edit on
    the editor screen is the right tool: it works on the render, where the model
    can see both the house and the sunroom, and restore_unchanged() keeps the
    edit from disturbing anything else.
    """
    # ROOF ONLY is an OPEN patio cover: a shingled roof on two posts and a
    # ledger, no walls at all. Checked before the wall system, which is blank
    # for this style (a cover has no walls, so the configurator stops asking
    # for a product line).
    is_roof_only = roof_style == "roof_only"
    noun = (
        "open patio cover"
        if is_roof_only
        else "screened porch"
        if wall_system == "2_inch"
        else "sunroom"
    )
    colour = _frame_color_word(wall_color)
    roof_only_opts = roof_only_opts or {}

    # KNEEWALL CLAUSE (user-requested, 2026-08-25). Only when the config
    # actually has one, so a kneewall-free job pays nothing for it.
    #
    # The kneewall is the last real source of variance in this pipeline. Measured
    # over 17 saved renders BEFORE the composite work of 2026-08-24 (lap texture,
    # contact shadow, tone-match): median 71% of the drawn band retained, and 8 of
    # 17 lost more than 30% of it - the model turning a knee-high solid wall into
    # a thin sill. The failure is bimodal, so it is a discrete "wall or sill"
    # decision rather than a proportion being misjudged, and nothing about the
    # input predicts which way it goes (not the drawn proportion, not the source
    # resolution, not input_fidelity - see docs/TODO.md).
    #
    # It points at the COMPOSITE rather than asserting the band is continuous.
    # That matters: a clause saying the kneewall "runs the full length of the
    # base" would invite the model to carry it straight across a door, which is a
    # failure this project has already had (2026-08-19, a full-height glass door
    # buried in siding). Wording failed to fix that twice; what fixed it was
    # drawing a trim board at the door jamb, and that is still doing the job. So
    # the extent stays a pixel question and this clause stays out of it.
    #
    # SCORE IT, don't assume it. `python measure_kneewall.py` reads retention off
    # any saved render for free, and the baseline above is what to beat. Note the
    # prompt is short on purpose - test_gpt_prompt.py caps it, because the
    # 1900-char Kontext instruction measurably LOST an A/B against the short one.
    kneewall_clause = (
        "Pay very close attention to where there is kneewall: keep the solid kneewall "
        "sections exactly the height and position they are drawn in the "
        "composite. " + _solid_kneewall_phrase(wall_data, visible_walls)
        + _mixed_kneewall_phrase(wall_data, visible_walls, door_spots)
        if _has_solid_kneewall(wall_data, visible_walls)
        # AFFIRMATIVE, and no shape or material the composite does not draw:
        # it names the region by position and gives it the one known value.
        # "not a solid skirt" would put `solid skirt` in the sentence, which is
        # how this project painted hinged doors over sliding ones.
        else (
            # ONE PANE (e940d1c9, 2026-11-12): sliding windows over unsplit
            # glass kneewalls get the pane count instead of "the same as the
            # glass above it", which the model read as copying the split pane
            # above. Says BOTH ends of the stile when the transom is there and
            # whole too, the 5d4f7c79 lesson: one half alone moves the other.
            "The low panel at the bottom of each window is glass: one single "
            "pane across the full width of the window, under the window's two "
            "sliding halves"
            + (
                ", and the transom across the top of each window is one single "
                "piece too. "
                if all(
                    b["transom"] and not b["split_transom"]
                    for b in _visible_bays(wall_data, visible_walls)
                    if "door" not in b["type"]
                )
                else ". "
            )
            if _all_kneewalls_glass(wall_data, visible_walls)
            and _kneewall_one_piece(wall_data, visible_walls)
            else f"The low panel at the bottom of every "
            f"{'window' if _door_in_view(wall_data, visible_walls) else 'bay'} "
            f"is glass, the same as the glass above it. "
            if _all_kneewalls_glass(wall_data, visible_walls)
            # ...and a room with NO kneewall anywhere needs the same sentence
            # for the same reason, one step more general. A wall of fixed_glass
            # or of fixed_transom is glazing straight to the floor and said
            # nothing at all, so the "solid band at the base" prior that beat
            # the pixels on 47dc11d9's glass kneewalls met even less argument
            # here -- there is not even a rail whose material could be read the
            # right way. Same rules: known value, affirmative, the words
            # "solid" and "skirt" nowhere in it, and every VISIBLE bay has to
            # carry the claim or it is not made.
            else (
                (
                    # NO TRANSOM IN VIEW: say the top too (user, 2026-11-05,
                    # cb14c8bc). A studio front wall of full-height sliders came
                    # back with a transom row the composite never drew; the
                    # model's prior is a sunroom with transoms. Affirmative, no
                    # "transom" noun, and only when every visible bay is one
                    # piece from floor to wall top.
                    "The glass in every bay is one piece from the floor all the "
                    "way up to the top of the wall. "
                    if wall_system != "2_inch"
                    and not any(b["transom"] for b in _visible_bays(wall_data, visible_walls))
                    else f"The {'insect screen' if wall_system == '2_inch' else 'glass'} "
                    f"runs all the way down to the floor in every bay. "
                )
                if _reaches_the_floor(wall_data, visible_walls, screen_options)
                else ""
            )
        )
    )

    # AFFIRMATIVE and material-free: it names what each band IS, never "no
    # divider". BOTH halves, always together: the transom half alone fixed the
    # transom on 5d4f7c79's regenerate and the model dropped the kneewall
    # split as well, reading "one piece" as the rule for the whole window.
    transom_clause = (
        "The low panel at the bottom of each window is two panes side by "
        "side, divided down the middle in line with the window's centre "
        "stile, while the transom across the top of each window is one "
        "single piece that spans the full width of the window. "
        if _transom_one_piece(wall_data, visible_walls)
        else ""
    )

    # DOOR CLAUSE (user-requested, 2026-08-25). Same conditional shape as the
    # kneewall one: only when the config has a door.
    #
    # The composite draws the right door - a sliding leaf with its own pull - but
    # the model still sometimes repaints it as a hinged entry door with a lever
    # (user render, 2026-08-25). Door style is a KNOWN value from the config, so
    # this states it rather than asking the model to read it off the pixels.
    #
    # Wording comes from GPT_DOOR_PHRASES, which describes the hardware THIS mode
    # actually draws — not DOOR_STYLE_EMPHASIS (that one describes the kontext
    # composite, which gets a leaf frame and a long vertical bar pull the gpt
    # composite does not draw) and not DOOR_STYLE_DESCRIPTIONS (its sliding entry
    # ends "not a hinged entry door", and including that negation once DOUBLED
    # the "hinged entry door" noun and made the model paint hinged doors,
    # 2026-07-12). Say what the door IS, never what it is not.
    # ROOF-ONLY CLAUSE. Conditional, like the kneewall and door ones, and it
    # costs a walled job nothing.
    #
    # This is the one style where the model's prior actively fights the
    # composite: every other render in this pipeline is an enclosed room, and
    # "sunroom" is the noun it has been given each time, so an open cover is
    # exactly the thing it wants to fill in with walls. wall_data is "[]" here,
    # so the kneewall and door clauses are both empty and this costs no net
    # length.
    #
    # AFFIRMATIVE, like every other clause in this function: it says what the
    # cover HAS. It does not say "no walls" or "not enclosed" — naming the thing
    # you do not want is how this project got hinged doors painted over sliding
    # ones (2026-07-12) and a door buried in siding (2026-08-19). The model
    # latches onto the noun, not the negation.
    #
    # MEASURED 2026-09-05, and the first version was WRONG in a way worth
    # keeping on the record. It read:
    #
    #   "It is open on every side: the roof rests on slim posts at the front and
    #    a ledger on the house wall, and the house siding, the patio floor and
    #    the yard behind stay fully visible in the gap between the posts,
    #    exactly as the composite shows them."
    #
    # It was written to stop the model WALLING the cover in. It overshot: the
    # model drew the cover SEE-THROUGH. Two real sessions came back as the bare
    # photo with a ghost of the structure over it — projecting each render onto
    # (composite − photo) put the drawn cover at 0.25 and 0.37 of its own
    # contrast, against 0.59-0.64 for three walled jobs through the identical
    # opening and tail. The only difference between those prompts is this
    # sentence.
    #
    # The cause is the balance, not the topic. At 634 chars the roof-only
    # instruction was 70% longer than the walled one (373) and carried FOUR
    # separate "leave it as it is" instructions to the walled prompt's two —
    # and one of them, "the patio floor and the yard behind stay fully visible",
    # asks in plain words for the things BEHIND the posts not to be covered up.
    # A model that follows literally has exactly one way to satisfy that and
    # "keep the posts" at once, and it took it.
    #
    # So the clause now states what is THERE (posts, ledger, open air between
    # them) and nothing about what must remain visible through it. If the model
    # goes back to walling the cover in, the next move is the COMPOSITE — the
    # posts and the gap are geometry, and geometry has beaten wording every time
    # in this codebase — not a longer sentence.
    roof_only_clause = ""
    if is_roof_only:
        # A solid wing or a solid gable makes "open on every side" affirmatively
        # WRONG, and that sentence sits high in a short instruction. The fix is a
        # DIFFERENT sentence, never the open one plus a correction: "it is open
        # on every side, except the left" is perception + condition + negation,
        # the exact shape this model's adherence degrades on. Same lesson as
        # GPT_DOOR_PHRASES["sliding"] promising "full-height glass panels" over a
        # transom and getting the transom deleted (2026-08-26).
        #
        # Written as ONE list rather than a clause per panel. Three repeated
        # "... is filled with a solid panel" clauses put the both-wings prompt at
        # 730 chars, over the 700 the roof-only cap allows — and CLAUDE.md is
        # explicit that a fourth length bump should trigger re-running the
        # short-vs-long A/B, not another bump. The list says the same thing in
        # ~70 fewer characters.
        posts, centre = _cover_posts_phrase(
            cover_posts, bool(roof_only_opts.get("gable")),
            bool(roof_only_opts.get("gableSolid")),
        )
        filled = [
            name
            for key, name in (
                ("gableSolid", "the gable end"),
                ("wingLeft", "the left side"),
                ("wingRight", "the right side"),
            )
            if roof_only_opts.get(key)
        ]
        if filled:
            parts = (
                filled[0]
                if len(filled) == 1
                else ", ".join(filled[:-1]) + " and " + filled[-1]
            )
            verb = "is filled with a solid panel" if len(filled) == 1 else "are filled with solid panels"
            # A matched siding colour on a clad cover (being tested): say what
            # the panels ARE, the same wording the walled kneewall uses, with
            # the tapped colour's name in place of "white" (_name_siding).
            cover_hex = roof_only_opts.get("sidingHex")
            if cover_hex and roof_only_opts.get("solidStyle") in ("vinyl", "hardieboard"):
                # The lap-course description in brackets is dropped here: the
                # composite draws the courses, and a cover's prompt is the one
                # where length has cost renders (see-through at 774).
                verb += " of " + COPY_HOUSE.replace(" wall right beside the sunroom", "")
            roof_only_clause = (
                f"The roof rests on {posts or 'slim solid posts'} and a ledger on the house "
                f"wall. {centre}Make sure to keep these posts fully solid and ensure that there is no transparent or see-through material anywhere. Above the beam, {parts} {verb}, exactly as drawn. "
            )
        else:
            roof_only_clause = (
                f"The roof rests on {posts or ('slim solid posts' if roof_only_opts.get('gable') else 'slim solid posts at the front')} and a ledger "
                f"on the house wall. {centre}Make sure to keep these posts fully solid and ensure that there is no transparent or see-through material anywhere. "
            )

        # OPEN GABLE END (user, 2026-09-06). Conditional like every other
        # clause: a studio has no gable end and a SOLID one is already named by
        # the filled list above, so only an open gable pays for this.
        #
        # It exists because the composite cannot express the difference. The
        # gable triangle is filled by the white ceiling behind it, framed by the
        # cross beam, the two rake boards and the centre post — which is
        # pixel-for-pixel what a solid gable panel with trim looks like. The
        # model painted a solid panel on a config with gableSolid false, and it
        # was right to: nothing in the picture said otherwise.
        #
        # GEOMETRY WAS TRIED FIRST and did not work. Shading the ceiling from
        # luma 228 to 168, well clear of the frames at 210, produced the same
        # solid panel a shade darker. The value relationship is not the cue, so
        # this is one of the few places in this pipeline where wording is the
        # only lever — and a real cover's ceiling is white, so the composite is
        # now correct again and the sentence carries the meaning.
        #
        # AFFIRMATIVE, and it names the SURFACE rather than the absence. "The
        # gable end is not filled in" would put "filled in" in the highest-
        # attention sentence of a short instruction, which is how this project
        # got hinged doors painted over sliding ones (2026-07-12) and a transom
        # deleted (2026-08-26). What is actually in that triangle is the roof's
        # own underside, so that is what it says, with "running back to the
        # house" doing the work of telling the model the surface RECEDES —
        # a flat panel does not.
        #
        # It also does NOT say what stays visible through the cover. That
        # phrasing ("the yard behind stays fully visible") is what produced two
        # see-through renders on 2026-09-05, and the guard in
        # tests/test_gpt_prompt.py still forbids it.
        #
        # UNMEASURED. A/B it in and out on the same composite before trusting
        # it: `python tools/comp_only.py <sid> out.jpg` is free, and the gable
        # end is a big enough region to score by eye.
        if is_roof_only and roof_only_opts.get("gable") and not roof_only_opts.get("gableSolid"):
            roof_only_clause += (
                "The gable end is an open triangle: inside it is the white "
                "underside of the roof, running back to the house. "
            )

    # `wall_system == "2_inch"` is how this builder already decides its noun
    # (screened porch vs sunroom); the wing material follows the same test,
    # because a screen room's non-solid wing is mesh and a glass room's is
    # glazing.
    wing_clause = _wing_phrase(
        wall_data, visible_walls, wall_system == "2_inch", roof_style, include_gable_wings
    )
    # THE MESH IS SEE-THROUGH (user, 2026-10-28: screened porches came back as
    # "black slates", which reads cartoony). The composite draws the screen as
    # flat dark mesh so the model keeps a wall there; nothing told it that
    # real insect screen is thin and you see the porch through it. A known
    # fact about the product, stated affirmatively. Unmeasured against
    # gpt-image-2; if it ever loses the screen entirely, cut it.
    screen_clause = (
        "The wall panels are fine charcoal insect screen mesh: thin and partly "
        "see-through, so the inside of the porch shows softly through it. "
        if wall_system == "2_inch" and not is_roof_only
        else ""
    )
    doors = _door_styles(wall_data, visible_walls)
    # AFFIRMATIVE ONLY, and no conditional. A guard was added here on 2026-09-02
    # after eight straight renders put a door on a wall that has none:
    #
    #   "(which is ONLY UNITS where the glass pane goes all the way to the
    #    ground, no kneewall. If you don't see something like this, DO NOT
    #    RENDER A DOOR)"
    #
    # It could never work, for three separate reasons, and it is worth keeping
    # the list because each one is a rule this file already follows:
    #
    #   1. It only exists when `doors` is non-empty — i.e. only when the config
    #      HAS a door. On a doorless config the whole clause is "", so the guard
    #      can never suppress the case it was written for.
    #   2. Negation. "DO NOT RENDER A DOOR" puts the words "render a door" in
    #      the highest-emphasis sentence of a short instruction. Including "not
    #      a hinged entry door" once DOUBLED that noun and the model painted
    #      hinged doors (2026-07-12) — which is why GPT_DOOR_PHRASES is
    #      affirmative-only.
    #   3. Perception + condition. "If you don't see something like this" asks
    #      the model to look, judge, then act — the exact shape the siding
    #      clause failed on ("match the house's siding, unless the house is
    #      brick") and was deleted for.
    #
    # And it cost 146 chars, 16% of the whole instruction, in a pipeline where
    # the long variant measurably LOST a head-to-head.
    #
    # The real fault was upstream and is fixed there: _door_styles was reporting
    # a door on a wall the camera cannot see. Visibility is a known value the
    # renderer can state, so it is stated, and this sentence goes back to
    # describing a door that is actually on screen.
    bay_grid_clause = _bay_grid_phrase(door_spots) if doors else ""

    # STYLE, then the FLOOR CONTRAST, then WHERE -- and that order is the point.
    # The style says what a door looks like, which the model already knew (it
    # drew a correct slider); the last two say WHICH BAY, which is the thing it
    # got wrong. The contrast sits immediately before the position so the two
    # facts that identify the bay are adjacent and agree: the bay where the
    # kneewall band stops IS the leftmost bay.
    # Singular or plural, agreeing with how many doors the camera can SEE.
    # `doors` is the distinct STYLES; the count comes from door_spots, which is
    # per door. They differ whenever one room has two doors of the same style.
    _n_doors = len([
        s for s in (door_spots or []) if isinstance(s, dict) and s.get("t") is not None
    ])
    # "each is" vs "they are" follows the PHRASES, not the style keys: two
    # sliding doors that differ only by a transom collapse to one phrase, and
    # "they are <one description>" does not agree with itself.
    _phrases = _door_phrases(doors, _threshold_drawn(wall_data, visible_walls))
    _lead = (
        f"Pay very close attention to the {_n_doors} doors: "
        + ("each is " if len(_phrases) == 1 else "they are ")
        if _n_doors > 1
        else "Pay very close attention to the door: it is "
    )
    door_clause = (
        _lead
        + " and ".join(_phrases)
        + ", exactly as drawn in the composite. "
        + _door_floor_contrast(wall_data, visible_walls)
        + _door_position_phrase(door_spots, noun)
        + _door_width_phrase(door_spots)
        # Beside the door it is about (e940d1c9 V2): the door's transom height
        # is a known value, and only said when every visible one agrees.
        + (
            f"The {'transoms over the doors are' if _n_doors > 1 else 'transom over the door is'} "
            f"exactly the same height as the "
            f"transoms over the windows, so their bottom edges line up at one "
            f"height across the whole {noun}. "
            if wall_system != "2_inch" and _transoms_line_up(wall_data, visible_walls)
            else ""
        )
        if doors
        else ""
    )

    # THE PROMPT MAY ONLY DESCRIBE WHAT IS IN THE COMPOSITE, and this sentence
    # is the one that broke that rule hardest, because it sits LAST -- the
    # highest-emphasis position in a short instruction -- and it asserts a roof.
    #
    # Session 819de3bc: a screened porch on a raised deck, camera on the lawn
    # below the eave. The composite drew the roof correctly, which from there
    # means edge on: a thin fascia line and no roof surface at all. Told to
    # shingle it anyway, the model manufactured a surface it could shingle -- a
    # hipped roof rising into what the composite drew as sky -- and absorbed the
    # solid wing beside it to make room. Exactly the door clause's failure on a
    # back-facing wall: naming what has no pixels is an instruction to invent it.
    #
    # FAILS OPEN. Only an explicit False drops the sentence, so an older
    # renderer, a harness, or any request where the camera could not be solved
    # keeps today's wording. Under-existing is decided from the config as well
    # as by the renderer, because that style draws no new roof at all and the
    # answer needs no camera to know.
    no_roof_drawn = roof_style == "under_existing"
    shingle_clause = (
        # A HIDDEN ROOF STILL HAS AN EDGE (user, 2026-11-16, 0c065d7a: a studio
        # shot from 3.6 ft, below the roof; the roof sentence was dropped and
        # with it the overhang, so the eave came back flush on both side walls).
        # Only the EDGE is named, never a surface or shingles: a roof surface
        # named with no pixels is what invented a hipped roof on 819de3bc.
        # NOT "as drawn in the composite": that line was copied pixel for
        # pixel, flat band and all (two paid renders). Older jobs looked real
        # because the shingle sentence made the model REPAINT the roof, edge
        # included; this gives the edge the same push without a surface.
        # "deep" fascia + soffit came back as a thick, boxy slab (user,
        # 2026-11-16): the product's roof is a slim aluminium panel.
        f" Make the top edge a real, finished roof eave: the slim {colour} "
        f"edge of an aluminum roof panel, only a few inches thick, "
        f"with the dark edge of the roof shingles just showing along its "
        f"top, overhanging the walls a little, with a soft shadow under it."
        if roof_visible is False and not no_roof_drawn and not is_roof_only
        else ""
        if roof_visible is False or no_roof_drawn
        else (
            f"Make sure that the {'patio cover' if is_roof_only else 'sunroom'} "
            f"roof is done with shingles matching the house."
            # OVERHANGS (user, 2026-11-05, cb14c8bc): renders came back with
            # the roof edge flush on the frame, though the composite draws the
            # overhang. Affirmative, and only beside the shingle sentence, so it
            # is never said about a roof that is not in view. Not on a patio
            # cover: its prompt is already at the length where renders went
            # see-through (the 774-char gutter clause).
            + ("" if is_roof_only else
               " Its edges overhang past the walls below, as drawn in the composite.")
        )
    )

    under_clause = _under_phrase(wall_data, roof_only_opts, roof_style, noun)
    deck_too = " and the deck under it" if "new wood deck frame" in under_clause else ""

    return _name_siding(wall_data, (
        # The opening names WALL DESIGN and PANEL LAYOUT. On an open cover both
        # are phantom nouns — there are no walls and no panels — and handing this
        # model a noun it cannot see is how it gets talked into drawing one
        # (hinged doors 2026-07-12, brick-coloured gable glass 2026-08-23). Say
        # what a cover actually has: structure, posts, roof line.
        f"Take this 3d composite config "
        f"{'roof design' if is_roof_only else 'wall design'} and turn it into a "
        f"photorealistic {noun}: keep the exact "
        f"{'structure, posts and roof line' if is_roof_only else 'structure, framing and panel layout'}"
        f" that is drawn. "
        # The grid, before anything that describes a single element. Stated
        # early and structurally, because what the model rebuilds wrong is the
        # DIVISION of the wall, not the parts.
        f"{bay_grid_clause}"
        f"The frames and posts are {colour}. "
        f"{roof_only_clause}"
        f"{screen_clause}"
        # Before the kneewall clause, never between it and the door:
        # those two are adjacent on purpose, because the bay where the
        # kneewall band stops IS the door's bay, and the two facts that
        # identify it have to agree side by side.
        f"{wing_clause}"
        f"{transom_clause}"
        f"{kneewall_clause}"
        f"{door_clause}"
        f"{under_clause}"
        f"Change ONLY the drawn {noun} itself{deck_too} — the house, "
        f"yard, patio, plants and sky stay exactly as they are in the photo. "
        # Left as "sunroom" for every walled style, deliberately: that wording
        # is what the measured A/B shipped with, and a screened porch reading
        # "sunroom roof" here has never been a reported problem. Only the open
        # cover, which has no shipped baseline to disturb, gets its own noun.
        f"{shingle_clause}"
    ))


def build_kontext_instruction(
    wall_system: str = "",
    wall_color: str = "white",
    roof_style: str = "",
    wall_data: str = "",
    wall_combo: str = None,
) -> str:
    """Edit instruction for FLUX Kontext (FLUX_REPAINT_MODE=kontext).

    Deliberately SHORT: with an editing model the composite image itself carries
    the config (which panels are glass/solid/screen, transoms, door position), so
    the text only needs the transformation + material appearance + a hard "change
    nothing else". Do not paste the long scene description here — instruction
    adherence degrades and the config is already in the pixels.
    """
    color = _frame_color_word(wall_color)
    is_screen = wall_system == "2_inch"
    noun = "screened porch" if is_screen else "sunroom"

    material_clause = (
        "panels drawn as dark mesh become charcoal insect screen mesh you can "
        "partly see through, with no glass anywhere"
        if is_screen else
        # Glass-tone wording history (2026-07-13, tuned against a real install
        # photo — this clause oscillates, don't re-trip the same wires):
        #   "interior faintly visible"        → bright creamy lit-room glow
        #   "interior unlit and shaded"       → still a lit room
        #   "stay as dark as they are drawn"  → flat DEAD-dark panes, no life
        # That round settled on DARK reflective glass, interior only hinted.
        #
        # OVERTURNED 2026-08-19, and deliberately — read this before reverting.
        # Those trials optimised for "looks like a real photo" in the abstract.
        # Put side by side with the REAL installed job from the same session
        # (LORA_review/identity_gap.html), dark-tinted glass is simply not the
        # product we sell: our installs show CLEAR glass with the room plainly
        # visible through it — furniture, floor, the house wall behind. The
        # instruction was steering the model away from our own product, and the
        # paired LoRA's whole appeal turned out to be that it had learned to
        # CONTRADICT this sentence. Verified on flux-kontext-dev, same composite
        # and seed, changing only this clause: interior became visible, the
        # kneewall picked up house-matching lap siding, per-unit sash frames and
        # a door handle appeared. Closes most of the identity gap for $0.03.
        # The old failure modes are avoided by naming CONCRETE objects seen
        # through the glass rather than brightness ("creamy glow" came from
        # asking for luminance; this asks for contents).
        # AFFIRMATIVE and SHORT, rewritten 2026-08-19 after this clause grew to
        # 3148 chars with 21 negations and started contradicting itself: a blanket
        # "never add a divider" cancelled the sliding-sash-split rule (operable
        # windows lost their splits) and "not french doors" / "no kneewall on the
        # door" handed the model the exact nouns it then drew — the same trap
        # QUALITY_SUFFIX documents ("FLUX latches onto the noun, not the not").
        # Say what IS there. Every rule here is scoped to "as drawn" so it reads
        # the composite instead of competing with it. If you add a case, REPLACE a
        # sentence rather than appending one.
        "panels drawn as glass become clear low-tint glass with the room visible "
        "through it — furniture, the floor, the wall behind — under a light sky "
        "sheen across the top of each pane; panels drawn as solid or white stay "
        "solid in the colour they are drawn; a window drawn with an offset "
        "half-pane keeps that two-pane sliding sash split; a glass door is glass "
        "from the floor to its head rail with a slim vertical pull handle where "
        "drawn, and the kneewall band ends at each side of that door so the "
        "door's glass reaches the ground"
    )
    roof_clause = (
        "the existing house roof above it stays completely unchanged"
        if roof_style == "under_existing" else
        "the drawn roof becomes dark asphalt shingles with fine horizontal "
        "courses matching the existing house roof, with a white fascia and "
        "gutter along the eave"
    )

    material_detail, door_detail = _kontext_config_details(
        wall_data, is_screen, wall_combo
    )
    extra = "".join(f" {d[0].upper()}{d[1:]}." for d in (material_detail, door_detail) if d)

    return (
        f"Turn the 3D-rendered {noun} overlay in this photo into a photorealistic "
        f"{color} aluminum-framed {noun}, as if actually built and professionally "
        "photographed. Keep its exact geometry: every frame, mullion, panel, "
        "kneewall, transom, and door stays exactly where and how it is drawn — do "
        f"not add, remove, move, or resize anything. {material_clause}; "
        f"{roof_clause}.{extra} Keep the house, yard, and everything outside the "
        "structure completely unchanged."
    )


# ─── Main prompt builder ──────────────────────────────────────────────────────

def build_prompt(
    selected_option_ids: list[str],
    wall_data: str = "",
    roof_style: str = "",
    wall_system: str = "",
    wall_color: str = "white",
    under_existing_shape: str = None,
    include_gable_wings: bool = True,
    wall_combo: str = None,
    screen_options: dict = None,
) -> tuple[str, str]:
    """
    Build (positive_prompt, negative_prompt) for the AI repaint step.

    Order: quality prefix (with frame colour) → roof → wall structure → option
    fragments → quality suffix.

    NOTE: negative_prompt is returned for completeness but the current models
    (flux-fill-dev / flux-canny-dev) do not accept a negative prompt input, so
    it is effectively unused downstream.
    """
    # 2_inch is the screen-room product line: insect screen, not glass. Every
    # glass-flavored fragment below has to be swapped, not just the wall list.
    is_screen_room = wall_system == "2_inch"
    prefix = quality_prefix(wall_color, is_screen_room)
    negative = NEGATIVE_PROMPT + (SCREEN_NEGATIVE_EXTRA if is_screen_room else "")
    try:
        wall_description = build_wall_description(wall_data, wall_combo)

        # Parse walls once for the structural checks below (transom presence,
        # gable orientation). Parse failures degrade to empty — same as before.
        walls = []
        if wall_data:
            try:
                walls = json.loads(wall_data) or []
            except (json.JSONDecodeError, TypeError):
                pass
        combo = _resolve_combo(walls, wall_combo)

        # Roof style enforcement. The roof colour comes entirely from the prompt
        # (Canny only conveys the roof's shape), so be explicit: dark asphalt
        # shingles that match the existing house roof, never a light/white roof.
        roof_fragments = {
            "gable": "peaked gable roof covered in dark gray-black matte asphalt shingles with fine, closely spaced horizontal shingle courses and subtle granular texture, exactly matching the existing house roof in color and texture, opaque solid shingled roof, matte and non-reflective, NOT a white roof, NOT a light roof, NOT a reflective or glossy roof, NOT a roof reflecting the sky, NOT a metal roof, NOT a glass roof",
            "studio":         "single-slope roof covered in dark asphalt shingles with fine, closely spaced horizontal shingle courses and subtle granular texture, matching the existing house roof in color and texture, opaque solid shingled roof, NOT a white, light, metal, or glass roof",
            "under_existing": "glass sunroom walls installed underneath the existing house roof, the existing roof stays unchanged above, no new roof added, the wall tops meet a white aluminum header beam just below the existing eaves",
            "roof_only":      "freestanding patio roof covered in dark asphalt shingles matching the existing house roof, opaque, NOT a white or metal roof",
        }
        roof_fragment = roof_fragments.get(roof_style, "dark asphalt shingled roof matching the existing house roof, opaque, not white")

        # Gable orientation depends on the rendered pair (TODO item 3): only the
        # Canny composite carried "peak toward the camera" before; now the prompt
        # says it too. In AB the gable end is the front wall (B); in BC the gable
        # end sits over the left side wall and the ridge runs across the view.
        #
        # ABC (3-wall capture) follows AB, and must: the renderer decides this
        # with `gableOnFront = cSpec.wall_id === "B"` (scene.html), and for a
        # 3-wall room cSpec IS wall B, so the composite draws the gable end
        # facing the camera. While ABC fell through to the BC wording, every
        # 3-wall gable job was told the ridge ran across the view over a picture
        # of a gable pointing straight at it.
        if roof_style == "gable":
            roof_fragment += (
                ", the triangular gable end faces the camera and the roof ridge "
                "runs from the front peak straight back toward the house"
                if combo in ("AB", "ABC") else
                ", the roof ridge runs horizontally parallel to the front wall "
                "and the triangular gable end sits over the left side wall"
            )

        # Under-existing: fold in the EXISTING roof's shape so the prompt is
        # consistent with the preserved roof in the photo (gable peak vs studio slope).
        if roof_style == "under_existing" and under_existing_shape in ("gable", "studio"):
            shape_word = "gable" if under_existing_shape == "gable" else "single-slope studio"
            beam_color = _frame_color_word(wall_color)
            # Screen rooms have no glass — say "screen" here too, or the walls the
            # composite draws as insect screen get repainted as glazing.
            wall_noun = (
                "screened porch walls of charcoal insect screen mesh"
                if is_screen_room else "glass sunroom walls"
            )
            infill_noun = "screen" if is_screen_room else "glass"
            if include_gable_wings:
                # Adding a NEW gable/wing infill (glass or solid) up to the roof.
                roof_fragment = (
                    f"{wall_noun} installed underneath the existing {shape_word} "
                    "house roof, the existing roof stays unchanged above, no new roof added, "
                    f"the wall tops meet a {beam_color} aluminum header beam just below the "
                    f"existing eaves, with a new {infill_noun} gable/wing infill filling the area "
                    "between the header beam and the existing roof"
                )
            else:
                # Walls only — the existing gable/end wall above is KEPT. No new
                # gable/wing infill; the walls simply run up to the existing header.
                roof_fragment = (
                    f"{wall_noun} installed underneath the existing {shape_word} "
                    "house roof, the existing roof AND its existing gable end wall stay "
                    "completely unchanged above, no new roof and no new gable infill added, "
                    f"the walls run straight up to meet a {beam_color} aluminum header "
                    "beam just below the existing eaves"
                )
        elif roof_style == "under_existing" and is_screen_room:
            roof_fragment = (
                "screened porch walls of charcoal insect screen mesh installed underneath "
                "the existing house roof, the existing roof stays unchanged above, no new "
                "roof added, the wall tops meet an aluminum header beam just below the eaves"
            )

        # Transom APPEARANCE constraint — NOT enforcement.
        # The per-unit wall_description already states exactly which units carry a
        # transom. The old code injected "transom band at top of EACH panel"
        # whenever ANY unit had one, which made the model add transoms everywhere
        # (symptom: transom where it shouldn't be). Here we only constrain how the
        # already-placed transoms LOOK — a single continuous band — which also
        # fights the model/LoRA tendency to split them. Kneewalls: no global
        # fragment at all; the per-unit description covers them precisely.
        #
        # Check actual panel TYPES on the RENDERED walls — the old substring test
        # ("transom" in wall_data) was always True because the JSON always contains
        # the key "unitTransomHeights", so every render got a transom fragment and
        # FLUX painted transoms on transom-less rooms.
        rendered_ids = WALL_POSITION_BY_COMBO[combo]
        has_transom = any(
            _panel_has_transom(pt)
            for w in walls if w.get("id") in rendered_ids
            for pt in w.get("panelTypes", [])
        )
        band_material = "screen mesh" if is_screen_room else "glass"

        # Panel integrity — ALWAYS on. History: the transom band sentence used to
        # be (buggily) always-on and its tail ("not divided, not split into
        # sections") doubled as the global anti-split constraint. When the transom
        # fix made it conditional, transom-less renders immediately started
        # splitting panels with extra mullions/mid-rails (2026-07-12 regression).
        # This is the explicit replacement, phrased per FRAMED OPENING so it
        # doesn't fight legitimate kneewall/transom sub-frames.
        unit_word = "screen mesh panel" if is_screen_room else "pane of glass"
        integrity_fragment = (
            f"each framed opening holds a single uninterrupted {unit_word}, "
            "not divided, not split into sections, "
        )
        transom_fragment = (
            f"any transom is a single continuous horizontal {band_material} band spanning the "
            "full width of its panel, not divided, not split into sections, "
            if has_transom else ""
        )
        kneewall_fragment = ""

        # Screen rooms: kneewall / chairrail / handrail span whole walls, so they
        # come from screen_options rather than the per-unit wall description.
        screen_fragment = ""
        if is_screen_room and screen_options:
            feats = []
            kn = screen_options.get("kneewall") or {}
            if kn.get("enabled"):
                style = (kn.get("solidStyle") or "panel").lower()
                # Describe the siding texture, not just the color — vinyl and
                # hardieboard read as horizontal lap courses (vinyl a tighter 4in
                # reveal, hardie a wider 8in), panel is a smooth flat board.
                style_word = {
                    "vinyl": "white vinyl lap siding with MANY clearly visible, closely spaced horizontal lap courses and dark shadow lines, distinct horizontal grooves, not a smooth flat panel",
                    "hardieboard": "white painted fiber-cement (hardieboard) lap siding with clearly visible, wider-spaced horizontal board courses and shadow lines",
                }.get(style, "smooth solid aluminum panel")
                h = kn.get("heightIn") or ""
                h_txt = f"{h}-inch " if h else ""
                feats.append(
                    f"a {h_txt}{style_word} kneewall skirt running along the bottom "
                    "of every screen wall below the screen mesh, stopping at any door "
                    "opening (no kneewall across the door); this lower kneewall is "
                    "white painted siding, NOT brick, NOT a brick wall, NOT masonry, "
                    "NOT stone, NOT a red brick foundation"
                )
            cr = screen_options.get("chairrail") or {}
            if cr.get("enabled"):
                h = cr.get("heightIn") or ""
                h_txt = f"{h}-inch " if h else ""
                feats.append(
                    f"a horizontal aluminum chairrail crossing every screen wall at "
                    f"{h_txt}height"
                )
            if (screen_options.get("handrail") or {}).get("enabled"):
                feats.append(
                    "a white aluminum handrail with THIN, closely spaced narrow vertical "
                    "balusters set behind the insect screen in the lower part of every "
                    "screen wall — the screen mesh continues unbroken over it, the "
                    "slim balusters are visible through/behind the screen, NOT thick "
                    "bars and NOT replacing the screen"
                )
            if feats:
                screen_fragment = ", ".join(feats) + ", "

        # Keywords that conflict with opaque roof enforcement — exclude these fragments
        ROOF_CONFLICT_KEYWORDS = [
            "glass roof", "glass panel", "glass gable", "glass ceiling",
            "insulated glass", "double pane", "energy efficient",
            "G1", "single pane", "uninsulated",
            "6-inch", "4-inch", "2-inch", "inch insulated",
            "all-season vinyl", "convertible screen",
            "SUNRM",  # already in prefix, skip duplicates from DB
        ]

        # The per-unit wall_description is the SINGLE source of truth for transoms
        # and kneewalls (which panels have them + their material). Some DB option
        # fragments (e.g. a "Transom Glass" upgrade whose fragment reads "transom
        # glass windows above main panels, upper glass transom band") describe them
        # GLOBALLY, which forces a transom onto EVERY panel — the real cause of
        # "transom where it shouldn't be". Drop any fragment that mentions them.
        STRUCTURE_REDUNDANT_KEYWORDS = ["transom", "kneewall", "knee wall", "knee-wall"]

        fragments = []
        if selected_option_ids:
            result = supabase.table("options")\
                .select("prompt_fragment, affects_visual, category, sort_order")\
                .in_("id", selected_option_ids)\
                .eq("affects_visual", True)\
                .order("category")\
                .order("sort_order")\
                .execute()

            for row in result.data:
                frag = row.get("prompt_fragment", "")
                if not frag:
                    continue
                # Skip fragments that conflict with opaque roof
                if any(kw.lower() in frag.lower() for kw in ROOF_CONFLICT_KEYWORDS):
                    logger.info(f"Skipping conflicting fragment: {frag[:60]}")
                    continue
                # Skip transom/kneewall fragments — handled per-unit, never global
                if any(kw in frag.lower() for kw in STRUCTURE_REDUNDANT_KEYWORDS):
                    logger.info(f"Skipping per-unit structure fragment: {frag[:60]}")
                    continue
                fragments.append(frag)

        middle_parts = []
        if roof_fragment:
            middle_parts.append(roof_fragment)
        middle_parts.append(integrity_fragment)
        if transom_fragment:
            middle_parts.append(transom_fragment)
        if kneewall_fragment:
            middle_parts.append(kneewall_fragment)
        if screen_fragment:
            middle_parts.append(screen_fragment)
        if wall_description:
            middle_parts.append(wall_description)
        if fragments:
            middle_parts.append(", ".join(fragments))

        if middle_parts:
            positive = prefix + " ".join(middle_parts) + ", " + QUALITY_SUFFIX
        else:
            positive = prefix + QUALITY_SUFFIX

        logger.info(f"Built prompt positive: {positive}")
        return positive, negative

    except Exception as e:
        logger.error(f"Prompt builder error: {str(e)}")
        return prefix + QUALITY_SUFFIX, negative