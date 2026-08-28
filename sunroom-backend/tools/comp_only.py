import base64, io, json, os, sys
from pathlib import Path
import httpx
from PIL import Image
# app/ lives one level up now that this file is in tests/ (or tools/).
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import supabase
# mountHeight is stored in INCHES in draft_state and converted to FEET at the
# API boundary (useConfigureState.ts ~L2057: `/12`). Reading draft_state directly
# BYPASSES that conversion, and the renderer multiplies by 12 again — a 133in
# peak became 133 FEET and the gable shot off the top of the frame. Any harness
# that talks to the renderer from draft_state must do this conversion itself.
def _mount_ft(ds):
    try:
        return str((float(ds.get("mountHeight") or 0)) / 12)
    except (TypeError, ValueError):
        return ""

SID = sys.argv[1]; out = sys.argv[2]
row = supabase.table("configurations").select("*").eq("id", SID).execute().data[0]
ds = row["draft_state"]; meta = ds.get("_meta") or {}
img = Image.open(io.BytesIO(httpx.get(row["house_photo_url"], timeout=60).content)).convert("RGB")
if max(img.size) > 1280: img.thumbnail((1280, 1280), Image.LANCZOS)
buf = io.BytesIO(); img.save(buf, "JPEG", quality=95); pb, (W, H) = buf.getvalue(), img.size
wc = json.loads(meta.get("wall_corners") or "{}"); pl = ds.get("selectedProductLine") or {}
# The FRONTEND stamps the structure-wide solid styles onto every unit as it builds
# wallDataForBackend (useConfigureState ~L1855). Reading draft_state RAW skips
# that, so the renderer falls back to kneewall_solid_style="panel" and draws a
# plain white skirt where the config says vinyl/hardieboard — this script then
# "proves" a material the user does not have. Same class as the mountHeight trap.
ss = ds.get("solidStyles") or {}
walls = json.loads(json.dumps(ds["walls"]))
for w in walls:
    for m in (w.get("unitMaterials") or []):
        m.setdefault("kneewallSolidStyle", ss.get("kneewall", "panel"))
        m.setdefault("transomSolidStyle", ss.get("transom", "panel"))
    if isinstance(w.get("gableGlass"), dict):
        w["gableGlass"].setdefault("solidStyle", ss.get("wing", "panel"))
r = httpx.post("http://localhost:3001/render", timeout=180, json={
    "photoBase64": base64.b64encode(pb).decode(), "photoW": W, "photoH": H,
    "pts": wc.get("_5pt"), "wallData": json.dumps(walls),
    "wallSystem": pl.get("wall_system") or "4_inch", "wallColor": ds.get("wallColor") or "white",
    "roofStyle": ds.get("roofStyle") or "gable", "mountHeight": _mount_ft(ds),
    "projectionDistance": ds.get("projectionDistance") or "", "wallCombo": ds.get("wallCombo"),
    "includeGableWings": ds.get("includeGableWings", True), "roofline": wc.get("_roofline"),
    # Must match what PRODUCTION sends (_render_payload uses FLUX_REPAINT_MODE),
    # or this "free check" renders a different composite than the app does.
    # scene.html is mode-aware: under "kontext" a sliding door gets a bold leaf
    # frame + a long vertical bar pull, under the live "gpt" it gets the small
    # C-shaped pull. Hardcoding kontext here made a bronze job look like it had
    # the wrong door hardware (user 2026-08-22) when the app was drawing it right.
    "repaintMode": os.getenv("FLUX_REPAINT_MODE", "gpt")})
r.raise_for_status()
j = r.json()
Path(out).write_bytes(base64.b64decode(j["composite"]))
print("fit:", json.dumps(j.get("fit"), indent=None), "| combo:", j.get("combo"))
