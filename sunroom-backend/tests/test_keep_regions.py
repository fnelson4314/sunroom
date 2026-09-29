"""KEEP regions and EXISTING bays: the customer's stone column survives the render.

    ./venv/Scripts/python.exe tests/test_keep_regions.py

A keep region is a polygon the rep traces on the camera screen (under-existing
only) around something the room is built AROUND. Two promises, both checked
here, and the ORDER in the second is the part that fails silently:

  1. the composite the model sees shows the photo inside the polygon;
  2. the re-lock copies the photo there too -- which only works if the polygon
     is cut out AFTER prepare_render_mask's 64px grow and the shadow union.
     Cut first and the grow paints straight back over it: every test of the
     helpers still passes and the model's repaint of the stone ships.
"""
import io
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from PIL import Image  # noqa: E402

from app.replicate_service import paste_keep, prepare_render_mask, subtract_keep  # noqa: E402
from app.tasks import _parse_keep  # noqa: E402
from app.prompt_builder import _threshold_drawn, _visible_bays  # noqa: E402


def png(img):
    b = io.BytesIO()
    img.save(b, format="PNG")
    return b.getvalue()


SQUARE = [(0.4, 0.4), (0.6, 0.4), (0.6, 0.6), (0.4, 0.6)]

# ── _parse_keep: malformed never fatal ────────────────────────────────────────
assert _parse_keep("") == []
assert _parse_keep("not json") == []
assert _parse_keep(json.dumps({"_6pt": [[0, 0]]})) == []
got = _parse_keep(json.dumps({"_keep": [SQUARE, [[0, 0], [1, 1]], "junk"]}))
assert got == [SQUARE], got  # the two-point one and the junk are dropped

# ── the re-lock: structure mask covers the square, keep must still win ────────
structure = Image.new("L", (200, 200), 0)
structure.paste(255, (60, 60, 140, 140))
lock, _ = prepare_render_mask(png(structure))
cut = Image.open(io.BytesIO(subtract_keep(lock, [SQUARE]))).convert("L")
assert cut.getpixel((100, 100)) == 0, "keep region still in the re-lock mask"
assert cut.getpixel((70, 70)) == 255, "structure outside the keep region was cut"
# The ORDER, measured: cutting before the grow is undone by the grow.
early = Image.open(io.BytesIO(subtract_keep(png(structure), [SQUARE])))
regrown, _ = prepare_render_mask(png(early.convert("L")))
assert Image.open(io.BytesIO(regrown)).getpixel((100, 100)) == 255, (
    "premise: a cut made BEFORE the grow is grown back over"
)

# ── paste_keep: photo inside, top outside, at TOP's resolution ───────────────
top = Image.new("RGB", (400, 400), (0, 0, 255))
photo = Image.new("RGB", (200, 200), (255, 0, 0))
out = Image.open(io.BytesIO(paste_keep(png(top), png(photo), [SQUARE])))
assert out.size == (400, 400)
r, g, b = out.getpixel((200, 200))
assert r > 240 and b < 15, (r, g, b)
r, g, b = out.getpixel((20, 20))
assert b > 240 and r < 15, (r, g, b)

# ── tasks.py wiring: STRUCTURAL, because the ordering is the whole bug ───────
tasks = (ROOT / "app" / "tasks.py").read_text(encoding="utf-8")
gen = tasks[tasks.index("def generate_sunroom("):]
i_prep = gen.index("prepare_render_mask(render_mask_bytes)")
i_union = gen.index("union_masks(composite_mask_bytes, shadow_mask_bytes)")
i_cut = gen.index("subtract_keep(lock_mask_bytes, keep_polys)")
assert i_prep < i_cut and i_union < i_cut, "keep cut must follow the grow and the shadow union"
assert gen.index("paste_keep(composite_bytes, photo_bytes, keep_polys)") < gen.index(
    "inpaint_image_url = upload_bytes(composite_bytes"
), "the model must be handed the composite WITH the stone in it"
refine = tasks[tasks.index("def refine_render("):tasks.index("def generate_sunroom(")]
tail = refine[refine.index("refine re-lock skipped"):]
assert "paste_keep(final_bytes" in tail, (
    "a touch-up must keep the stone even with the refine re-lock OFF"
)

# ── EXISTING bays: never counted as a panel ──────────────────────────────────
walls = json.dumps([{"id": "A", "panelTypes": ["fixed_tk", "existing"]}])
assert [b["type"] for b in _visible_bays(walls)] == ["fixed_tk"]
# A wall of doors plus a stone column still has nothing for a threshold to
# tell apart -- mirrors hasNonDoor in scene.html.
assert _threshold_drawn(json.dumps([{"id": "B", "panelTypes": ["door", "existing"]}])) is False
server = (ROOT / "sunroom-3d" / "server.js").read_text(encoding="utf-8")
assert re.search(r'u\.panel_type === "existing"\) continue;', server), (
    "doorSpots counts an existing bay in the instruction's grid"
)
scene = (ROOT / "sunroom-3d" / "scene.html").read_text(encoding="utf-8")
assert 'if (unit.panel_type === "existing") {' in scene, "scene.html builds a panel in an existing bay"

print("keep regions: traced objects ship as photographed; existing bays build and count nothing")
