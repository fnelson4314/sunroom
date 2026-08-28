"""A/B one session's repaint across gpt-image models, scored on kneewall retention.

    python ab_fidelity.py <session_id> [model ...]

    # default arm: the model .env is running, plus gpt-image-1.5
    python ab_fidelity.py 530bae44-... openai/gpt-image-1.5

COSTS AI CREDITS: one image edit per model listed. The composite is free.

WHY. gpt-image-2 exposes no `input_fidelity`; gpt-image-1.5 and gpt-image-1 do,
and that is OpenAI's own control for "stay faithful to the input image" - the
exact failure being chased (a drawn kneewall coming back as a thin sill about
half the time). run_gpt_image() already sends the parameter for any model that
is not gpt-image-2, so this is a model-slug swap, not new pipeline code.

Scored with measure_kneewall.score(), the same function the database-wide scan
uses, so a number here is comparable to the 17-render baseline.

NOTE the score is taken on the RAW model output, before the pipeline's
background restore. That restore masks the surroundings back to the photo and
never touches the structure, so kneewall retention is unaffected - but it does
mean these images are not what the app would ship, only what it would ship the
structure of.
"""
import io
import os
import sys
import uuid

import httpx
from PIL import Image

import measure_kneewall as MK
# app/ lives one level up now that this file is in tests/ (or tools/).
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.database import supabase
from app.prompt_builder import build_gpt_instruction
from app.replicate_service import run_gpt_image
from comp_harness import build_payload, render_composite


# gpt-image-1.5 / -1 accept ONLY 1:1, 3:2, 2:3 (live 422 from Replicate). Our
# composites are 4:3, which only gpt-image-2 takes. run_gpt_image() dropped its
# letterbox when we moved to -2, so to score -1.5 fairly the pad has to happen
# here: pad the 4:3 composite out to 3:2, generate, crop the pad back off. That
# keeps the frame pixel-aligned with the masks, so the retention number stays
# comparable to the 17-render baseline. Resizing 3:2 back to 4:3 instead would
# squash the image non-uniformly and corrupt the very height being measured.
LEGACY_RATIOS = {"1:1": 1.0, "3:2": 1.5, "2:3": 2 / 3}


def _pad_to_ratio(img: Image.Image, ratio: float) -> tuple[Image.Image, tuple]:
    w, h = img.size
    if w / h >= ratio:
        nw, nh = w, round(w / ratio)
    else:
        nw, nh = round(h * ratio), h
    box = ((nw - w) // 2, (nh - h) // 2)
    # Mid grey, not white: a white pad reads as more skirt at the frame edge.
    canvas = Image.new("RGB", (nw, nh), (128, 128, 128))
    canvas.paste(img, box)
    return canvas, (box[0], box[1], box[0] + w, box[1] + h)


def main(argv: list[str]) -> None:
    if not argv:
        print(__doc__)
        sys.exit(1)
    session_id = argv[0]
    models = argv[1:] or [
        os.getenv("GPT_IMAGE_MODEL", "openai/gpt-image-2"),
        "openai/gpt-image-1.5",
    ]

    payload, row = build_payload(session_id)
    comp_bytes, meta = render_composite(session_id)

    comp_img = Image.open(io.BytesIO(comp_bytes)).convert("RGB")

    def upload(img: Image.Image) -> str:
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=95)
        path = f"debug-composites/ab-{uuid.uuid4()}.jpg"
        supabase.storage.from_("renders").upload(
            path, buf.getvalue(), {"content-type": "image/jpeg"}
        )
        return supabase.storage.from_("renders").get_public_url(path)

    comp_url = upload(comp_img)

    ds = row["draft_state"]
    prompt = build_gpt_instruction(
        wall_system=payload["wallSystem"],
        wall_color=payload["wallColor"],
        wall_data=payload["wallData"],
    )
    print(f"composite: {comp_url}")
    print(f"prompt:    {prompt}\n")

    for model in models:
        fid = "n/a" if "gpt-image-2" in model else os.getenv("GPT_IMAGE_FIDELITY", "high")
        print(f"--- {model}  (input_fidelity={fid})")
        legacy = "gpt-image-2" not in model
        if legacy:
            ar = comp_img.width / comp_img.height
            r = min(LEGACY_RATIOS, key=lambda k: abs(LEGACY_RATIOS[k] - ar))
            padded, crop = _pad_to_ratio(comp_img, LEGACY_RATIOS[r])
            send_url = upload(padded)
            print(f"    padded {comp_img.size} -> {padded.size} for {r}")
        else:
            send_url, crop = comp_url, None
        try:
            out_url = run_gpt_image(send_url, prompt, model_slug=model)
        except Exception as e:
            print(f"    FAILED: {type(e).__name__}: {e}\n")
            continue
        import httpx

        out_img = Image.open(io.BytesIO(httpx.get(out_url, timeout=180).content))
        out_img = out_img.convert("RGB")
        if crop:
            out_img = out_img.crop(crop)
        if out_img.size != comp_img.size:
            out_img = out_img.resize(comp_img.size, Image.LANCZOS)
        _b = io.BytesIO()
        out_img.save(_b, "PNG")
        out_bytes = _b.getvalue()
        m = MK.score(comp_bytes, meta, out_bytes, model)
        if not m:
            print("    could not score (too few usable columns)\n")
            continue
        flag = "  <-- COLLAPSED" if m["retention"] < 0.7 else "  OK"
        print(
            f"    kneewall retained {m['retention']*100:5.1f}%"
            f"  (worst column {m['worst']*100:5.1f}%, n={m['columns']}){flag}"
        )
        print(f"    {out_url}\n")
        tag = model.split("/")[-1].replace(".", "")
        out_img.save(f"_ab_{tag}.png")


if __name__ == "__main__":
    main(sys.argv[1:])
