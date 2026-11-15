import functools
import httpx
from PIL import Image, ImageChops, ImageFilter, ImageOps
import io
import time
import logging
from app.config import REPLICATE_API_TOKEN, SUPABASE_URL
from PIL import ImageDraw
import os
from app.lora_config import get_lora_url

logger = logging.getLogger(__name__)

HEADERS = {
    "Authorization": f"Token {REPLICATE_API_TOKEN}",
    "Content-Type": "application/json"
}

POLL_INTERVAL = 3
# Give up on ONE prediction after five minutes and let Celery start a fresh one
# (user, 2026-09-13). This was 600 — a ceiling nobody ever meant to reach. A
# healthy gpt-image-2 edit lands in about 99s, so ten minutes is not patience,
# it is a rep watching a spinner while a stalled provider call goes nowhere, and
# with generate_sunroom's max_retries=2 the old worst case was near 30 minutes.
#
# The case that prompted it: on 2026-09-13 a prediction ran 363s and then came
# back `failed: ReadTimeout` from Replicate's own call into OpenAI. The retry
# after it took 99s and succeeded. All of that waiting bought nothing.
#
# This is a WAIT BUDGET, not an estimate of how fast the model is. Raise it only
# if a real, SUCCEEDING prediction is measured above it — a cap that fires on
# healthy work turns one slow render into three, which is strictly worse.
MAX_WAIT = 300
MAX_INPAINT_SIZE = 1280  # FLUX Fill Pro optimal range — stays square-ish at any aspect ratio
LORA_SCALE = float(os.getenv("LORA_SCALE", "0.85"))




# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

class PermanentUpstreamError(Exception):
    """An upstream failure that retrying cannot fix.

    Bad credentials, no billing, a malformed request: the same call will fail
    the same way in ten seconds. `generate_sunroom` retries twice on ANY
    exception, and the whole pipeline — including the 3D composite — runs again
    each time. A revoked Replicate token therefore cost FOUR renderer runs
    before failing identically (observed in production 2026-09-07), and with
    several reps that is real load bought for nothing.

    NOT for 429 or 5xx: those are exactly the cases a retry exists for.
    """


def _handle_http_error(e: httpx.HTTPStatusError):
    status = e.response.status_code
    if status == 401:
        raise PermanentUpstreamError(
            "Replicate API key is invalid or missing"
        )
    elif status == 402:
        raise PermanentUpstreamError(
            "Replicate account requires payment — add billing at replicate.com/account/billing"
        )
    elif status == 422:
        raise PermanentUpstreamError(
            f"Replicate rejected the request (422) — check input fields: {e.response.text}"
        )
    elif status == 429:
        raise Exception("Replicate rate limit hit — retry later")
    else:
        raise Exception(f"Replicate API error {status}: {e.response.text}")


def _cancel_prediction(client: httpx.Client, prediction_id: str) -> None:
    """Best-effort cancel, so giving up locally also stops the work upstream.

    Without it the abandoned prediction keeps running on Replicate after we have
    stopped caring, and the Celery retry starts a SECOND one beside it — two
    charges and two GPUs for one render the rep will only ever see once.

    Never raises. This runs on the failure path, and a cancel that fails must not
    replace the timeout with a less useful error.
    """
    try:
        client.post(
            f"https://api.replicate.com/v1/predictions/{prediction_id}/cancel",
            headers=HEADERS,
            timeout=10,
        )
        logger.info(f"Cancelled prediction {prediction_id} after {MAX_WAIT}s")
    except Exception as e:
        logger.warning(f"Could not cancel prediction {prediction_id}: {e}")


def _poll_prediction(client: httpx.Client, prediction_id: str):
    """Shared polling loop. Handles both list and string output formats."""
    elapsed = 0
    while elapsed < MAX_WAIT:
        time.sleep(POLL_INTERVAL)
        elapsed += POLL_INTERVAL

        poll = client.get(
            f"https://api.replicate.com/v1/predictions/{prediction_id}",
            headers=HEADERS
        )
        poll.raise_for_status()
        result = poll.json()
        status = result.get("status")

        logger.info(f"Prediction {prediction_id} status: {status} ({elapsed}s)")

        if status in ("starting", "processing"):
            continue
        elif status == "succeeded":
            output = result.get("output")
            # SD-style models return a list of URLs; FLUX returns a single URL string
            if isinstance(output, list):
                return output[0]
            return output
        elif status == "failed":
            logger.error(f"Prediction {prediction_id} failed: {result.get('error')}")
            raise Exception(f"AI generation failed: {result.get('error')}")
        elif status == "canceled":
            # Ours from the timeout below, or someone's from the dashboard.
            # Either way it will never produce output, and without this branch a
            # cancelled prediction falls through every arm and gets re-polled
            # until MAX_WAIT — burning the whole budget on a settled answer.
            logger.error(f"Prediction {prediction_id} was cancelled")
            raise Exception("AI generation was cancelled")

    # Plain Exception on purpose: a stall is exactly what a retry is FOR, so it
    # must NOT be a PermanentUpstreamError. See the retry-policy note in
    # CLAUDE.md and tests/test_retry_policy.py.
    _cancel_prediction(client, prediction_id)
    raise Exception(f"AI generation timed out after {MAX_WAIT}s")


# ---------------------------------------------------------------------------
# Versioned model predictions (SHA hash) — used for MiDaS etc.
# POST /v1/predictions  { "version": "<sha>", "input": {...} }
# ---------------------------------------------------------------------------

def _create_prediction(client: httpx.Client, url: str, payload: dict, max_429_retries: int = 4):
    """
    POST to a Replicate predictions endpoint, backing off on 429 (honouring the
    Retry-After header) so transient rate limits self-heal instead of failing
    the whole task. Returns the parsed JSON body of the created prediction.
    """
    response = None
    for attempt in range(max_429_retries + 1):
        response = client.post(url, headers=HEADERS, json=payload)
        if response.status_code == 429 and attempt < max_429_retries:
            try:
                wait = float(response.headers.get("retry-after"))
            except (TypeError, ValueError):
                wait = 5.0
            wait = min(max(wait, 1.0), 30.0)
            logger.warning(
                f"Replicate 429 — backing off {wait:.0f}s "
                f"(attempt {attempt + 1}/{max_429_retries})"
            )
            time.sleep(wait)
            continue
        response.raise_for_status()
        return response.json()
    response.raise_for_status()  # retries exhausted — surface the final 429
    return response.json()


def run_prediction(model_version: str, input_data: dict):
    try:
        with httpx.Client(timeout=httpx.Timeout(60.0)) as client:
            result = _create_prediction(
                client,
                "https://api.replicate.com/v1/predictions",
                {"version": model_version, "input": input_data},
            )
            prediction_id = result["id"]
            logger.info(f"Started versioned prediction {prediction_id}")
            return _poll_prediction(client, prediction_id)

    except httpx.HTTPStatusError as e:
        _handle_http_error(e)
    except httpx.TimeoutException:
        raise Exception("AI service timed out")


# ---------------------------------------------------------------------------
# Named model predictions (owner/model slug) — used for FLUX Fill Pro etc.
# POST /v1/models/{owner}/{model}/predictions  { "input": {...} }
#
# FLUX Fill Pro has no public version SHA — requires this separate endpoint.
# NOTE: community models (e.g. yorickvp/llava-13b) 404 on this endpoint — they
# must resolve a version via get_latest_version and run through /v1/predictions.
# Verified live 2026-07-12 (the judge silently no-opped because of this).
# ---------------------------------------------------------------------------

def get_latest_version(owner_model: str) -> str:
    """Resolve a model's latest version SHA (needed to run community models via
    the versioned /v1/predictions endpoint)."""
    try:
        with httpx.Client(timeout=httpx.Timeout(30.0)) as client:
            response = client.get(
                f"https://api.replicate.com/v1/models/{owner_model}",
                headers=HEADERS,
            )
            response.raise_for_status()
            version = (response.json().get("latest_version") or {}).get("id")
            if not version:
                raise Exception(f"No latest_version found for {owner_model}")
            logger.info(f"Resolved {owner_model} → version {version[:12]}…")
            return version
    except httpx.HTTPStatusError as e:
        _handle_http_error(e)


def run_model_prediction(owner_model: str, input_data: dict):
    try:
        with httpx.Client(timeout=httpx.Timeout(60.0)) as client:
            result = _create_prediction(
                client,
                f"https://api.replicate.com/v1/models/{owner_model}/predictions",
                {"input": input_data},
            )
            prediction_id = result["id"]
            logger.info(f"Started model prediction {prediction_id} ({owner_model})")
            return _poll_prediction(client, prediction_id)

    except httpx.HTTPStatusError as e:
        _handle_http_error(e)
    except httpx.TimeoutException:
        raise Exception("AI service timed out")


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

# The ONLY place a house photo may be fetched from: our own public bucket.
#
# Every caller passes a URL the CLIENT supplied (/generate/preview, /scene,
# /generate, and whatever a PATCH stored on the row), and these fetches run
# inside Railway's private network, beside a renderer with no auth and Redis.
# Without this, any signed-in caller could make the server request any address
# it can reach (SSRF). Checked at FETCH time, never at save time: a draft save
# that refused an odd URL would lose the rep's work, while a render that
# refuses it fails exactly as it already would on a URL that is not a photo.
# Every stored house_photo_url was under this prefix when this went in
# (94 of 94 non-null rows, 2026-10-05).
PHOTO_URL_PREFIX = (
    f"{SUPABASE_URL.rstrip('/')}/storage/v1/object/public/renders/"
    if SUPABASE_URL else None
)

# Formats a house photo can legitimately be. Pillow otherwise auto-detects
# dozens (EPS, JPEG 2000, fonts...), and those parsers carry most of its CVEs.
# An iPhone's multi-picture JPEG comes back as format "MPO", but Pillow opens
# it through the JPEG plugin, so "JPEG" covers it. Do NOT add "MPO" here: it is
# not a registered opener and Image.open raises KeyError for EVERY file.
PHOTO_FORMATS = ("JPEG", "PNG", "WEBP")


def _fetch_photo(image_url: str) -> Image.Image:
    if not PHOTO_URL_PREFIX or not str(image_url).startswith(PHOTO_URL_PREFIX):
        raise ValueError("The house photo must be uploaded to storage first")
    with httpx.Client(timeout=30) as client:
        resp = client.get(image_url)
        resp.raise_for_status()
    # UPRIGHT, THE WAY THE REP SAW IT (2026-10-28). A phone JPEG often stores
    # its pixels sideways plus an EXIF Orientation tag; the browser honours
    # the tag, so the points were plotted on the upright photo, and Pillow
    # does not. An iPhone 17 Pro Max original (5712x4284, Orientation 6)
    # uploaded from Kevin's Surface rendered its preview rotated 90 degrees,
    # while the same picture re-saved upright rendered fine for Foster.
    img = Image.open(io.BytesIO(resp.content), formats=PHOTO_FORMATS)
    return ImageOps.exif_transpose(img).convert("RGB")


# CACHED BY URL (2026-10-26): it was 1.2s of the 3D viewer's 2.2s, paid again
# on every open, to download and re-encode a photo that never changes -- every
# upload has its own file name, and the one path that overwrites
# (draft-<localId>.jpg) has never actually replaced its object. Bytes are
# immutable, a failed fetch raises and is not cached, and 16 x ~0.5MB is the
# whole cost. ponytail: per process, so the api and the worker each warm their own.
@functools.lru_cache(maxsize=16)
def prepare_photo(image_url: str, max_size: int = MAX_INPAINT_SIZE) -> bytes:
    """The resized house photo, as BYTES. No uploads, no round trip.

    Every caller that needs the photo needs its PIXELS -- the composite is built
    from `photo_bytes`. `prepare_and_mask` instead uploaded the resized JPEG to
    Supabase and handed back a URL, and all four of those callers then
    immediately downloaded it again:

        resized_url, _ = prepare_and_mask(...)
        photo_bytes = client.get(resized_url).content

    So each preview, each 3D-viewer solve, each refine and each generate paid an
    upload plus a download for bytes that were already in memory, and left an
    `inpaint-<uuid>.jpg` in the bucket that nothing ever reads again. The URL was
    used for nothing else -- verified across every call site before this existed.

    Byte-identical to what the old path produced: the same `thumbnail` at the
    same `max_size` and the same `quality=95`, and storage hands back exactly
    what was uploaded. So the composite, the camera solve and the mask are
    unchanged; only the two network hops are gone.
    """
    source = _fetch_photo(image_url)
    orig_w, orig_h = source.size
    if orig_w > max_size or orig_h > max_size:
        source = source.copy()
        source.thumbnail((max_size, max_size), Image.LANCZOS)
        logger.info(
            f"Source image: {orig_w}x{orig_h} -> {source.size[0]}x{source.size[1]}"
        )
    else:
        logger.info(f"Source image: {orig_w}x{orig_h} (no resize)")

    buf = io.BytesIO()
    source.save(buf, format="JPEG", quality=95)
    return buf.getvalue()


def prepare_and_mask(
    image_url: str,
    box_x1: float,
    box_y1: float,
    box_x2: float,
    box_y2: float,
    feather_px: int = 6,
    max_size: int = MAX_INPAINT_SIZE,
) -> tuple[str, str]:
    """
    Download the source image, resize it to max_size if needed, generate a
    feathered inpainting mask, upload both to Supabase.

    Returns (resized_image_url, mask_url).

    IMPORTANT: pass resized_image_url to run_flux_fill_inpaint, NOT the
    original house photo URL. Image and mask must have matching dimensions
    or FLUX will reject the request.

    Why we resize:
      Smartphone photos are typically 4000-5000px wide. FLUX Fill Pro is
      optimised for 1024-1536px. At full resolution the model loses track of
      scale and placement — the sunroom ends up in a corner or malformed.
      Resizing to MAX_INPAINT_SIZE fixes this with no loss of perceived quality
      in the final render.

    feather_px is intentionally lower (12) than the old generate_box_mask (18)
    because the image is now smaller — 12px on a 1280px image is proportionally
    correct.
    """
    from app.database import supabase
    import uuid

    source = _fetch_photo(image_url)
    orig_w, orig_h = source.size
    logger.info(f"Source image: {orig_w}×{orig_h}")

    # Resize down if needed — thumbnail() preserves aspect ratio
    if orig_w > max_size or orig_h > max_size:
        source = source.copy()
        source.thumbnail((max_size, max_size), Image.LANCZOS)
        logger.info(f"Resized to {source.size[0]}×{source.size[1]} for inpainting")

    w, h = source.size

    # Upload resized image — FLUX receives this, not the original
    img_buf = io.BytesIO()
    source.save(img_buf, format="JPEG", quality=95)
    img_buf.seek(0)
    img_path = f"house-photos/inpaint-{uuid.uuid4()}.jpg"
    supabase.storage.from_("renders").upload(
        img_path,
        img_buf.getvalue(),
        {"content-type": "image/jpeg"}
    )
    resized_image_url = supabase.storage.from_("renders").get_public_url(img_path)
    logger.info(f"Uploaded resized image: {resized_image_url}")

    # Generate mask at resized dimensions using normalized coordinates
    px1 = int(box_x1 * w)
    py1 = int(box_y1 * h)
    px2 = int(box_x2 * w)
    py2 = int(box_y2 * h)
    logger.info(f"Mask rectangle: ({px1},{py1}) → ({px2},{py2}) on {w}×{h}")

    mask = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask)
    draw.rectangle([px1, py1, px2, py2], fill=255)

    if feather_px > 0:
        mask = mask.filter(ImageFilter.GaussianBlur(radius=feather_px))

    mask_buf = io.BytesIO()
    mask.save(mask_buf, format="PNG")
    mask_buf.seek(0)
    mask_path = f"masks/{uuid.uuid4()}.png"
    supabase.storage.from_("renders").upload(
        mask_path,
        mask_buf.getvalue(),
        {"content-type": "image/png"}
    )
    mask_url = supabase.storage.from_("renders").get_public_url(mask_path)
    logger.info(f"Uploaded mask: {mask_url}")

    return resized_image_url, mask_url


def build_silhouette_mask(
    composite_bytes: bytes,
    original_bytes: bytes,
    threshold: int = 16,
    close_px: int = 9,
    grow_px: int = 5,
    feather_px: int = 16,
) -> tuple[bytes, float]:
    """
    Build a full-structure inpaint mask by diffing the 3D composite against the
    original photo: every pixel the renderer changed (frames, glass tint, roof,
    shadow) becomes part of the mask. This captures the EXACT rendered sunroom
    silhouette — roof peak included — which a projected bounding box can't.

    Pipeline: abs colour diff → threshold → morphological close (fills glass
    interiors whose tint is faint) → slight grow to catch frame edges → feather.

    Returns (png_bytes, coverage_fraction). coverage_fraction lets the caller
    fall back to a bounding-box mask if the diff captured implausibly little
    (e.g. an almost-transparent overlay over a busy background).
    """
    import numpy as np

    comp = Image.open(io.BytesIO(composite_bytes)).convert("RGB")
    orig = Image.open(io.BytesIO(original_bytes)).convert("RGB")
    if comp.size != orig.size:
        orig = orig.resize(comp.size, Image.LANCZOS)

    c = np.asarray(comp).astype(np.int16)
    o = np.asarray(orig).astype(np.int16)
    diff = np.abs(c - o).sum(axis=2)  # 0..765 per pixel
    binary = (diff > threshold).astype(np.uint8) * 255
    mask = Image.fromarray(binary, "L")

    # Morphological close (dilate then erode) fills faint-glass interior holes.
    if close_px > 0:
        k = close_px * 2 + 1
        mask = mask.filter(ImageFilter.MaxFilter(k)).filter(ImageFilter.MinFilter(k))
    # Grow a touch so thin frame edges and the contact shadow are fully covered.
    if grow_px > 0:
        mask = mask.filter(ImageFilter.MaxFilter(grow_px * 2 + 1))
    if feather_px > 0:
        mask = mask.filter(ImageFilter.GaussianBlur(feather_px))

    coverage = float((np.asarray(mask) > 32).mean())

    buf = io.BytesIO()
    mask.save(buf, format="PNG")
    return buf.getvalue(), coverage


def prepare_render_mask(
    mask_bytes: bytes,
    threshold: int = 40,
    grow_px: int = 40,
    feather_px: int = 8,
) -> tuple[bytes, float]:
    """
    Turn the renderer's exact structure mask (white structure on black) into a
    clean inpaint/re-lock mask. Unlike the diff-based silhouette mask, this is
    pixel-perfect to the geometry and immune to background tone-mapping, so it
    can never balloon to cover the whole frame. Returns (png_bytes, coverage).

    THE FEATHER RAMPS OUTWARD ONLY. Every pixel the renderer drew comes back at
    alpha 255, always, and the soft join to the background lives entirely
    OUTSIDE the structure. This is a guarantee, not a tuning: `composite_masked`
    blends per pixel, so alpha 0.66 literally means 66% model output and 34%
    original photograph, and any drawn pixel below 255 is shipped see-through.

    The old version blurred the shape in place, which put that ramp on BOTH
    sides of every edge. On a wall that is a rounding error. On a patio cover it
    is the whole structure, and it is why roof-only renders came back
    transparent while sunrooms never did (measured 2026-09-06, session
    322b6521):

        a post is 36px wide and only 9-12px of it were fully opaque —
        alpha ran 0.66 / 0.79 / 0.88 / 0.94 / 0.98 / 1.00 / 0.98 / 0.87 / 0.66
        across it, so two thirds of every post was alpha-blended with the grass
        and patio behind it before the salesperson ever saw it;

        48.4% of a cover's drawn structure was fully opaque, against 92.9% for
        an under-existing sunroom and 92.8% for a studio one. A sunroom's widest
        row is 742px of structure with 717 of them opaque.

    That capped what the pipeline could ship: the best raw gpt-image-2 output of
    the day measured 0.675 of the composite's own contrast and went out at
    0.617. An opaque cover was not reachable at any prompt or seed.

    Same bug, smaller, has been here before. grow/feather were 4/14 in the canny
    era and were cut to 3/8 on 2026-07-13 because "at THIN structure edges — the
    roof rake/eave is only a few px wide — a 14px feather blends the AI roof
    ~50/50 with the photo behind it", reported then as a faded, semi-transparent
    overhang. Halving it moved the threshold instead of removing it. The refine
    path fixed the same class properly by going strictly binary (CLAUDE.md:
    averaging two independent generations of one scene IS the see-through
    structure the blend was meant to prevent); this keeps the soft outer join
    and gets the same guarantee inside.

    GROW IS 40px, NOT 3, AND THAT IS THE OTHER HALF OF THE FIX. Opacity was only
    ever half the problem: gpt-image-2 also PLACES members a few tens of pixels
    off the composite, worst at the far end of the structure where its
    perspective drifts. Measured twice on real renders — session 322b6521 put a
    post 36px right of the drawn one, session 3a9b7a1b put the two far posts 35px
    right (98-135 and 316-329 against a mask at 52-110 and 270-318) while the
    three near ones landed within 3px. With a 3px grow the model's post fell
    almost entirely OUTSIDE the mask and the re-lock replaced it with the
    photograph, leaving a part-width sliver that reads exactly like a
    see-through post. 40px contains both measured displacements with headroom.

    The obvious alternative does not work and was measured: keeping AI pixels
    "wherever the AI differs from the photo" cannot separate a displaced post
    from ordinary regeneration. On that render |AI - photo| averaged 30 with 21%
    of pixels over 40 even MORE than 60px away from any structure — the model
    re-renders the whole frame, so there is no threshold that finds the post.

    What 40px costs: a halo that wide around every drawn member ships the AI's
    version of the grass/patio instead of the photograph's. It is the model's own
    edit of those pixels, not an invention, and the outward feather ramps it into
    the photo rather than cutting. The house, sky, neighbours and far yard are
    still pixel-exact, which is what the re-lock exists to protect.
    """
    import numpy as np

    img = Image.open(io.BytesIO(mask_bytes)).convert("L")
    hard = img.point(lambda p: 255 if p > threshold else 0)

    grown = hard
    # Push the edge out before blurring, so the ramp lands on the dilation
    # rather than eating into the drawn shape. THREE feather radii, not one: a
    # Gaussian sits at 0.5 on the step it is blurring and does not reach 1.0
    # again until ~2.5 sigma inside it, so a bare grow+feather dilation held only
    # 28 opaque pixels past the edge when grow said 40. The opaque reach is what
    # has to contain the model's placement drift, so it is what gets budgeted.
    out_px = max(grow_px, 0) + 3 * max(feather_px, 0)
    if out_px > 0:
        grown = grown.filter(ImageFilter.MaxFilter(out_px * 2 + 1))
    soft = grown.filter(ImageFilter.GaussianBlur(feather_px)) if feather_px > 0 else grown

    # The guarantee. A Gaussian is not compactly supported, so the dilation
    # alone is not proof — this is. Nothing the renderer drew can ship blended.
    binary = ImageChops.lighter(soft, hard)

    coverage = float((np.asarray(binary) > 32).mean())

    buf = io.BytesIO()
    binary.save(buf, format="PNG")
    return buf.getvalue(), coverage


def prepare_regional_masks(
    glass_mask_bytes: bytes, structure_mask_bytes: bytes
) -> tuple[bytes, bytes]:
    """Masks for the TWO-STEP regional assembly: (glass_expanded, frames).

    Step 1 pastes AI glass through glass_expanded — DILATED past the pane edge so
    the composite's teal glass ring can never peek out around the AI glass (the
    eroded-mask v1 did the opposite and every pane got a teal halo, user report
    2026-08-15). Step 2 pastes the composite's exact FRAMES (structure minus raw
    glass) back on top, overwriting the AI bleed — so glass reaches the exact
    pane edge AND the frames are pixel-exact.
    """
    import numpy as np

    g_img = Image.open(io.BytesIO(glass_mask_bytes)).convert("L")
    s_img = Image.open(io.BytesIO(structure_mask_bytes)).convert("L")
    if s_img.size != g_img.size:
        s_img = s_img.resize(g_img.size, Image.LANCZOS)
    g = g_img.point(lambda p: 255 if p > 40 else 0)
    s = s_img.point(lambda p: 255 if p > 40 else 0)

    glass_expanded = g.filter(ImageFilter.MaxFilter(7)).filter(
        ImageFilter.GaussianBlur(2)
    )
    frames = Image.fromarray(
        (((np.asarray(s) > 128) & ~(np.asarray(g) > 128)).astype(np.uint8)) * 255
    ).filter(ImageFilter.GaussianBlur(1))

    def _png(im):
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        return buf.getvalue()

    return _png(glass_expanded), _png(frames)


def run_flux_fill_lora(
    image_url: str,
    mask_url: str,
    prompt: str,
    negative_prompt: str,
    wall_system: str,
    roof_style: str,
    strength: float = 1.0,
    seed: int | None = None,
) -> str:
    """
    FLUX Fill Dev with trained sunroom LoRA.
    Falls back to base FLUX Fill Dev if no LoRA is trained for this combo.

    This is a TRUE inpaint: pixels outside the mask are preserved exactly, so
    the house/pool/sky stay your real photo. `strength` controls how much the
    masked sunroom region is changed relative to the (already-correct) 3D
    composite underneath:
      - low (~0.3-0.5) → hug the composite tightly: keep the exact panel/gable
        config and just restyle grey→photoreal glass/aluminum. PREFERRED — the
        composite is the source of truth, we only want a material restyle.
      - high (~0.8-1.0) → free to reinvent the masked region; drifts the config.

    LoRA is OFF by default (FLUX_FILL_USE_LORA): the trained one carried
    watermark text. Re-enable only with a clean retrained LoRA.
    """
    use_lora = os.getenv("FLUX_FILL_USE_LORA", "false").lower() == "true"

    input_data = {
        "image":          image_url,
        "mask":           mask_url,
        "prompt":         prompt,
        "num_inference_steps": 50,
        "guidance":       30,
        "strength":       strength,
        "output_format":  "jpg",
        "output_quality": 95,
    }
    # Distinct seed per parallel variation → different photoreal outputs from the
    # same composite/mask. Omit (None) to let Replicate randomise.
    if seed is not None:
        input_data["seed"] = seed

    lora_url = get_lora_url(wall_system, roof_style) if use_lora else None
    if lora_url:
        input_data["extra_lora"]       = lora_url
        input_data["extra_lora_scale"] = LORA_SCALE
        logger.info(f"FLUX Fill with LoRA ({wall_system}, {roof_style}) strength={strength}: {lora_url[:50]}...")
    else:
        why = "disabled via env" if not use_lora else "none for this combo"
        logger.info(f"FLUX Fill base (no LoRA — {why}) strength={strength}")

    return run_prediction(
        "black-forest-labs/flux-fill-dev",
        input_data,
    )


def composite_masked(ai_image_url: str, base_bytes: bytes, mask_bytes: bytes) -> bytes:
    """
    Force the final image to differ from the base photo ONLY inside the mask.

    Some inpaint/img2img models (this ControlNet one included) renoise the whole
    frame and treat the mask as soft guidance, so the house, pool and sky come
    back subtly redrawn — and any text artifacts spread everywhere. We composite
    the AI output over the ORIGINAL photo through the feathered mask, guaranteeing
    everything outside the sunroom silhouette stays pixel-identical and confining
    any model artifacts to the region we actually wanted changed.
    """
    with httpx.Client(timeout=60) as client:
        resp = client.get(ai_image_url)
        resp.raise_for_status()
    return composite_bytes_masked(resp.content, base_bytes, mask_bytes)


def union_masks(a_bytes: bytes, b_bytes: bytes) -> bytes:
    """Pixel-wise max of two L-mode masks (resized to a's size). Used to extend
    the background re-lock to structure ∪ contact-shadow so the rendered ground
    shadow survives the photo restore."""
    from PIL import ImageChops

    a = Image.open(io.BytesIO(a_bytes)).convert("L")
    b = Image.open(io.BytesIO(b_bytes)).convert("L")
    if b.size != a.size:
        b = b.resize(a.size, Image.LANCZOS)
    buf = io.BytesIO()
    ImageChops.lighter(a, b).save(buf, format="PNG")
    return buf.getvalue()


def _core_median(a, mask_bytes, size):
    """Median colour of the pixels well inside a renderer mask (None if tiny)."""
    import numpy as np

    m = Image.open(io.BytesIO(mask_bytes)).convert("L").resize(size, Image.NEAREST)
    core = np.asarray(m.filter(ImageFilter.MinFilter(7))) > 200
    return np.median(a[core], axis=0) if core.sum() >= 300 else None


def siding_contrast(img_bytes: bytes, siding_mask_bytes: bytes, glass_mask_bytes: bytes):
    """Keep matched siding from looking like GLASS in the composite the AI sees.

    3294cc1e (2026-11-11): the tapped siding #8E9CA6 drew at (143,156,165) and
    the door's glass at (141,162,165). A door is told apart from a window over
    a kneewall by its glass running to the floor, so with the two the same
    colour every bay read alike and the model moved the door onto the other
    unit. When they are that close, the composite's siding is darkened (same
    hue) for the MODEL only; match_siding puts the tap back on the output.
    Returns (bytes, changed). The free preview never comes through here.
    """
    import numpy as np

    img = Image.open(io.BytesIO(img_bytes)).convert("RGB")
    a = np.asarray(img, np.float32)
    siding = _core_median(a, siding_mask_bytes, img.size)
    glass = _core_median(a, glass_mask_bytes, img.size)
    if siding is None or glass is None or np.abs(siding - glass).max() >= SIDING_GLASS_MIN_DIFF:
        return img_bytes, False
    luma = np.array([0.299, 0.587, 0.114], np.float32)
    target = np.clip(siding * (0.6 * float(glass @ luma) / max(float(siding @ luma), 1.0)), 0, 255)
    hex_ = "#" + "".join(f"{int(round(v)):02X}" for v in target)
    return match_siding(img_bytes, siding_mask_bytes, hex_, reach_px=1), True


# Closest the composite's siding may sit to its glass (max channel difference).
# 3294cc1e collided at 9; the default white siding sits ~90 away.
SIDING_GLASS_MIN_DIFF = 40


def match_siding(img_bytes: bytes, siding_mask_bytes: bytes, hex_: str, reach_px: int = 25) -> bytes:
    """Put the model's siding back on the rep's tapped colour (user, 2026-11-06).

    The composite draws the siding at exactly `hex_` (scene.html
    correctSiding), and the model repaints it anyway, following the colour
    WORD: #A2A29C, named "greige (a warm grey-beige)", came back beige on
    6724f789. So the same correction runs on the model's output: the median of
    its siding pixels (darkest and brightest fifth dropped) is scaled in
    linear light onto the tap. A gain, so courses and sun/shade survive.

    Where: the renderer's siding mask, grown 12px because the model draws a
    few pixels off it, and only pixels within reach of the siding's own colour,
    so a frame or glass inside that band is left alone.
    """
    import numpy as np

    img = Image.open(io.BytesIO(img_bytes)).convert("RGB")
    m = Image.open(io.BytesIO(siding_mask_bytes)).convert("L").resize(img.size, Image.NEAREST)
    a = np.asarray(img, np.float32)
    core = np.asarray(m.filter(ImageFilter.MinFilter(7))) > 200  # off the edges
    if core.sum() < 300:
        return img_bytes
    lin = lambda v: np.where(v > 10.31475, ((v / 255 + 0.055) / 1.055) ** 2.4, v / 255 / 12.92)
    px = a[core]
    luma = px @ np.array([0.299, 0.587, 0.114], np.float32)
    lo, hi = np.percentile(luma, [20, 80])
    landed = np.median(px[(luma >= lo) & (luma <= hi)], axis=0)
    target = np.array([int(hex_[k:k + 2], 16) for k in (1, 3, 5)], np.float32)
    gain = np.clip(lin(target) / np.maximum(lin(landed), 1e-4), 0.25, 4)
    # Reach: the grown mask, AND close to what the model drew as siding.
    # reach_px=1 is the exact mask (the composite, where nothing drifted).
    near = np.asarray(m.filter(ImageFilter.MaxFilter(reach_px)) if reach_px > 1 else m) > 128
    near &= np.abs(a - landed).max(axis=2) < 45
    w = np.asarray(
        Image.fromarray((near * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)),
        np.float32,
    )[..., None] / 255
    out = lin(a) * (1 + (gain - 1) * w)
    out = np.clip(out, 0, 1)
    out = np.where(out > 0.0031308, 1.055 * out ** (1 / 2.4) - 0.055, out * 12.92) * 255
    logger.info(
        f"match_siding: landed {landed.round().astype(int).tolist()} -> "
        f"{target.astype(int).tolist()} gains {np.round(gain, 3).tolist()}"
    )
    buf = io.BytesIO()
    Image.fromarray(out.round().astype(np.uint8)).save(buf, format="JPEG", quality=95)
    return buf.getvalue()


def keep_mask(size: tuple[int, int], polys: list, feather_px: float = 1.5) -> "Image.Image":
    """WHITE everywhere except the rep's traced KEEP regions, which are black.

    `polys` are in 0-1 PHOTO space (the camera's own normalisation), so one
    trace scales onto the composite, the mask and an upscaled render alike. A
    small feather softens the cut so a frame ending on the stone does not stop
    on a stair-stepped edge; it straddles the traced line, and the rep traces
    the stone's outline, so the half-pixel either side is both.
    """
    w, h = size
    m = Image.new("L", (w, h), 255)
    d = ImageDraw.Draw(m)
    for poly in polys:
        d.polygon([(x * w, y * h) for x, y in poly], fill=0)
    return m.filter(ImageFilter.GaussianBlur(feather_px)) if feather_px > 0 else m


def paste_keep(top_bytes: bytes, photo_bytes: bytes, polys: list) -> bytes:
    """The photograph back inside every KEEP region, at TOP's resolution.

    Used on the composite BEFORE the model sees it (so it builds around the
    stone it can see) and on any output that did not go through the re-lock,
    which is the only other thing that puts photo pixels back."""
    top = Image.open(io.BytesIO(top_bytes))
    buf = io.BytesIO()
    keep_mask(top.size, polys).save(buf, format="PNG")
    return composite_bytes_masked(top_bytes, photo_bytes, buf.getvalue(), reference="top")


def subtract_keep(mask_bytes: bytes, polys: list) -> bytes:
    """A re-lock mask with the KEEP regions cut OUT of it, so step 8 copies
    the photograph there.

    Must run AFTER prepare_render_mask and the shadow union, never before:
    prepare_render_mask grows the structure by 64px, and a region cut first is
    simply grown back over — the model's repaint of the stone would ship."""
    m = Image.open(io.BytesIO(mask_bytes)).convert("L")
    buf = io.BytesIO()
    ImageChops.darker(m, keep_mask(m.size, polys)).save(buf, format="PNG")
    return buf.getvalue()


def composite_bytes_masked(
    top_bytes: bytes,
    base_bytes: bytes,
    mask_bytes: bytes,
    reference: str = "base",
) -> bytes:
    """Image.composite with all three inputs as bytes: mask=255 → top, 0 → base.

    `reference` picks whose resolution the result takes.

    "base" (default) is right when the BASE is the truth being protected — the
    canny path composites the AI output over the original photo precisely so
    everything outside the mask stays pixel-identical to it.

    "top" is for the refine re-lock, where the top image IS the deliverable. The
    default silently halved every refined render: the re-lock passes the refined
    render as `top` and the RESIZED HOUSE PHOTO as `base`, and on a session whose
    photo is 512x384 that dragged a 1024x768 render (FINAL_UPSCALE had just
    doubled it) back down to 512x384. Measured on session 530bae44: render 1 was
    1024x768, every refine after it 512x384, and the chain visibly softened —
    reported as "faint overlaps between consecutive generations". The second
    refine lost nothing more (renders 2 and 3 are 83.5% bit-identical, so
    restore_unchanged was doing its job); the damage was all in the first one.
    """
    top = Image.open(io.BytesIO(top_bytes)).convert("RGB")
    base = Image.open(io.BytesIO(base_bytes)).convert("RGB")
    mask = Image.open(io.BytesIO(mask_bytes)).convert("L")

    target = top.size if reference == "top" else base.size
    if top.size != target:
        top = top.resize(target, Image.LANCZOS)
    if base.size != target:
        base = base.resize(target, Image.LANCZOS)
    if mask.size != target:
        mask = mask.resize(target, Image.LANCZOS)

    out = Image.composite(top, base, mask)

    buf = io.BytesIO()
    # subsampling=0 (4:4:4). The default 4:2:0 smears chroma across the thin
    # frame/mullion lines, and a refinement chain re-encodes those same lines
    # once per edit.
    out.save(buf, format="JPEG", quality=95, subsampling=0)
    return buf.getvalue()


def _global_shift(a: "Image.Image", b: "Image.Image", max_dim: int = 256):
    """Best-fit (dx, dy) between two frames, by phase correlation.

    Cheap insurance for the one assumption restore_unchanged rests on: that the
    model returned the SAME framing, so the previous render still registers over
    the new one. When it does not (gpt-image sometimes re-frames or re-scales a
    refine), a pixel diff compares unrelated pixels and every guard downstream is
    reading noise. numpy's FFT, no new dependency.
    """
    import numpy as np

    small = (max_dim, int(max_dim * a.size[1] / a.size[0])) if a.size[0] >= a.size[1] \
        else (int(max_dim * a.size[0] / a.size[1]), max_dim)
    fa = np.asarray(a.convert("L").resize(small, Image.BILINEAR), dtype=float)
    fb = np.asarray(b.convert("L").resize(small, Image.BILINEAR), dtype=float)
    fa -= fa.mean()
    fb -= fb.mean()
    A, B = np.fft.fft2(fa), np.fft.fft2(fb)
    r = A * np.conj(B)
    r /= np.abs(r) + 1e-9
    cc = np.fft.ifft2(r).real
    dy, dx = np.unravel_index(int(np.argmax(cc)), cc.shape)
    h, w = cc.shape
    if dy > h // 2:
        dy -= h
    if dx > w // 2:
        dx -= w
    # back to full-resolution pixels
    return dx * a.size[0] / small[0], dy * a.size[1] / small[1]


def restore_unchanged(
    new_bytes: bytes,
    prev_bytes: bytes,
    thresh: int = 26,
    open_px: int = 9,
    grow_px: int = 5,
) -> bytes:
    """Keep every pixel a follow-up edit did not actually touch.

    gpt-image redraws the WHOLE frame on every call — it is not a local inpaint.
    So a chain of refinements re-reconstructs the untouched structure once per
    edit, and each pass lays down slightly softer, slightly wobblier frame lines.

    THE MASK IS STRICTLY BINARY, AND THAT IS THE WHOLE POINT (rewritten
    2026-08-23). Every pixel comes wholly from the new render or wholly from the
    previous one. Never a mix.

    The previous version thresholded the diff and then ran MaxFilter(9) +
    GaussianBlur(7) over it. It was tuned on one session where the diff was
    cleanly bimodal (a coherent edited wall at 30-90, untouched structure idling
    at 10-16). In the general case the diff along frame lines is FRAGMENTED —
    thin broken slivers — so blurring never drove those areas to solid white.
    They settled mid-grey, and Image.composite at mid-grey means AVERAGE THE TWO
    RENDERS. Measured over 12 real refine steps across 4 sessions: 6.6% to 14.3%
    of every frame was partial alpha, in several cases a larger area than the
    part that actually received the new render. Averaging two independent
    generations of the same scene is precisely how you get doubled edges and a
    see-through structure — the code written to prevent ghosting was
    manufacturing it on every single edit.

    So: threshold, then OPEN (erode then dilate) to delete anything thinner than
    open_px, which is what removes the slivers without touching a real edited
    region; CLOSE to fill pinholes; grow a small safety margin so the edit's own
    soft boundary lands inside the mask; then hard-binarise. No feather. A seam
    is not a risk here because outside the edit the two renders are nearly
    identical anyway — that is the entire premise of restoring them.

    A binary mask also makes CHAINING lossless: pixels outside an edit are now
    bit-identical to the previous render, so generation loss cannot accumulate
    across a sequence of edits the way it did when every pass re-averaged.

    Guard rails, in order — each one returns the model's output untouched rather
    than compositing, because shipping one clean generation always beats
    blending two:
      - the frames disagree on aspect ratio (the model re-framed);
      - they do not register to within a couple of pixels (phase correlation);
      - after cleaning there is no coherent changed region, i.e. the model
        nudged everything a little and nothing in particular — nothing to
        localise, so nothing to restore;
      - the change covers most of the frame, i.e. the request was global
        ("make it evening").
    """
    from PIL import ImageChops, ImageStat

    new = Image.open(io.BytesIO(new_bytes)).convert("RGB")
    prev = Image.open(io.BytesIO(prev_bytes)).convert("RGB")

    # A re-frame cannot be undone by resizing — it would stretch the previous
    # render and diff unrelated pixels.
    ar_new = new.size[0] / new.size[1]
    ar_prev = prev.size[0] / prev.size[1]
    if abs(ar_new - ar_prev) / ar_new > 0.02:
        logger.info(
            f"restore_unchanged: aspect changed {ar_prev:.3f} -> {ar_new:.3f} "
            "(model re-framed) — passing output through"
        )
        return new_bytes
    if prev.size != new.size:
        prev = prev.resize(new.size, Image.LANCZOS)

    try:
        dx, dy = _global_shift(new, prev)
        if max(abs(dx), abs(dy)) > 2.5:
            logger.info(
                f"restore_unchanged: frames offset by ({dx:.1f}, {dy:.1f})px — "
                "previous render no longer registers, passing output through"
            )
            return new_bytes
    except Exception as e:  # registration is insurance, never a hard failure
        logger.warning(f"restore_unchanged: registration check skipped ({e})")

    d = ImageChops.difference(new, prev).convert("L").filter(ImageFilter.GaussianBlur(3))
    hard = d.point(lambda v: 255 if v > thresh else 0)

    # OPEN: erode then dilate. Anything thinner than open_px (the sliver noise
    # along every frame line) disappears; a real edited region survives at
    # roughly its original size.
    opened = hard.filter(ImageFilter.MinFilter(open_px)).filter(ImageFilter.MaxFilter(open_px))
    # CLOSE: dilate then erode, to fill pinholes inside what survived.
    closed = opened.filter(ImageFilter.MaxFilter(open_px)).filter(ImageFilter.MinFilter(open_px))
    # Small safety margin so the edit's own soft edge is inside the mask, then
    # hard-binarise. Growing costs nothing now: extra pixels simply come from
    # the new render, and out there the two renders agree anyway.
    mask = closed.filter(ImageFilter.MaxFilter(grow_px)).point(
        lambda v: 255 if v >= 128 else 0
    )

    coverage = ImageStat.Stat(mask).mean[0] / 255
    if coverage < 0.002:
        logger.info(
            f"restore_unchanged: no coherent changed region (coverage {coverage:.2%}) — "
            "passing output through rather than blending"
        )
        return new_bytes
    if coverage > 0.60:
        logger.info(
            f"restore_unchanged: change covers {coverage:.1%} — treating as a global "
            "request, passing output through"
        )
        return new_bytes

    # A SCATTERED change is the model redrawing everything slightly off, not an
    # edit (user, 2026-11-05, cb14c8bc: blotchy, jagged siding after every
    # touch-up). gpt-image re-renders the frame a pixel or two out, so every
    # lap course, window edge and frame line differs a little; the mask became
    # strips across the whole house, and splicing them into the previous
    # render made a striped patchwork. A real edit (a roof colour, a gutter, a
    # wider overhang) is a SOLID shape: closing it barely grows it. Measured on
    # that session's four touch-ups: solidity 0.53-0.70 at a 31px close (on a
    # 640px-wide copy), against ~1.0 for a band or a line. Below 0.8 ship the
    # model's one coherent picture instead of a patchwork of two.
    small = mask.resize((640, max(1, round(640 * mask.size[1] / mask.size[0]))), Image.NEAREST)
    solid = small.filter(ImageFilter.MaxFilter(31)).filter(ImageFilter.MinFilter(31))
    solidity = ImageStat.Stat(small).mean[0] / max(1e-6, ImageStat.Stat(solid).mean[0])
    if solidity < 0.8:
        logger.info(
            f"restore_unchanged: change is scattered (solidity {solidity:.2f}, "
            f"covers {coverage:.1%}) — a redraw, not a local edit; passing output through"
        )
        return new_bytes

    logger.info(
        f"restore_unchanged: edit covers {coverage:.1%}, rest restored bit-exact "
        "from the previous render"
    )
    buf = io.BytesIO()
    Image.composite(new, prev, mask).save(buf, format="PNG")
    return buf.getvalue()


def run_flux_control_dev(
    control_image_url: str,
    prompt: str,
    wall_system: str,
    roof_style: str,
    seed: int | None = None,
) -> str:
    """
    First-party Black Forest Labs structure-conditioned generation
    (black-forest-labs/flux-canny-dev by default; set FLUX_CONTROL_MODEL to
    flux-depth-dev to switch). Replaces the community ControlNet model, which
    baked watermark/text artifacts into every output.

    The model derives Canny edges from control_image internally and generates a
    clean photoreal image that follows the rendered sunroom's frame/panel/gable
    geometry — a hard structure lock, which fixes both the text artifacts (clean
    first-party weights) and the wrong panel config (edges are a constraint).

    There is no mask input — the whole frame is regenerated — so the caller MUST
    composite the result back over the original photo (composite_masked) to keep
    the house/pool/sky untouched.

    Field names follow the BFL Replicate family (same as flux-fill-dev): `guidance`,
    `num_inference_steps`, `extra_lora`/`extra_lora_scale`. Official model → runs
    via the /v1/models/{owner}/{model}/predictions endpoint.
    """
    model    = os.getenv("FLUX_CONTROL_MODEL", "black-forest-labs/flux-canny-dev")
    guidance = float(os.getenv("FLUX_CONTROL_GUIDANCE", "30"))
    steps    = int(os.getenv("FLUX_CONTROL_STEPS", "28"))
    use_lora = os.getenv("FLUX_CONTROL_USE_LORA", "false").lower() == "true"

    input_data = {
        "prompt":              prompt,
        "control_image":       control_image_url,
        "guidance":            guidance,
        "num_inference_steps": steps,
        "output_format":       "jpg",
        "output_quality":      95,
    }
    # Distinct seed per parallel variation → different photoreal outputs from the
    # same composite. Omit (None) to let Replicate randomise.
    if seed is not None:
        input_data["seed"] = seed

    # LoRA is OFF by default — the previous one carried watermarks. Re-enable only
    # with a clean retrained LoRA via FLUX_CONTROL_USE_LORA=true.
    if use_lora:
        lora_url = get_lora_url(wall_system, roof_style)
        if lora_url:
            input_data["extra_lora"]       = lora_url
            input_data["extra_lora_scale"] = float(os.getenv("FLUX_CONTROL_LORA_SCALE", "0.6"))
            logger.info(f"{model} with LoRA: {lora_url[:50]}...")
    else:
        logger.info(f"{model} (no LoRA) guidance={guidance} steps={steps}")

    return run_model_prediction(model, input_data)


# Finish prompt for the nano-banana finisher (FINISH_MODEL=google/nano-banana-2).
# Hardened keep-everything wording: in the bake-off this model produced the most
# photographic finish BUT rewrote structure when unconstrained (deleted a
# kneewall, drift 0.102) — the config gate catches any such rewrite and falls
# back to the guaranteed assembly, so the prompt's job is to maximize the
# hold rate, not to be the safety mechanism.
# aspect_ratio values gpt-image-2 accepts (Replicate schema, 2026-08-21).
# Used to pick the nearest one to the source so nothing has to be padded.
GPT_IMAGE_RATIOS = {
    "1:1": 1.0, "3:2": 1.5, "2:3": 2 / 3, "4:3": 4 / 3,
    "3:4": 0.75, "16:9": 16 / 9, "9:16": 9 / 16,
}


NANO_FINISH_PROMPT = (
    "Make this look like a crisp professional real-estate photograph. Improve "
    "material realism, lighting and texture only. Keep every structural element "
    "exactly as it is: every frame, mullion, pane of glass, kneewall panel, "
    "siding course, door and handle stays exactly where and how it is drawn - "
    "do not add, remove, move, resize or merge anything, and do not change the "
    "house, yard or background."
)


def run_gpt_image(image_url: str, prompt: str, model_slug: str = None) -> str:
    """OpenAI gpt-image edit of the 3D composite (FLUX_REPAINT_MODE=gpt).

    Chosen over the FLUX Kontext family after a head-to-head on a hard config
    (2026-08-20, user): gpt-image-2 held the drawn layout where every Kontext
    variant and every paired-LoRA checkpoint regularized a whole-wall door into
    windows. It follows the picture instead of needing to be argued with.

    PROMPT LENGTH is the one thing to be careful with here: deliberately SHORT.
    The long Kontext instruction is 1900 chars of prohibitions accumulated from
    arguing with FLUX; handed to a model that follows literally it competes with
    the image for attention and did measurably worse in the A/B.
    build_gpt_instruction() keeps it to two lines.

    This used to LETTERBOX 4:3 -> 3:2 and crop back, on the belief that these
    models only emit 1:1/3:2/2:3. Not true for gpt-image-2 (verified against the
    Replicate schema AND a live call, 2026-08-21): aspect_ratio takes 4:3 and
    returns 1536x1152. Dropping the letterbox removes a pad, a crop and two JPEG
    round-trips per call — which is most of the chained-refinement "ghosting",
    since a refine feeds its own output back in and the losses compounded.
    """
    import io as _io
    import uuid as _uuid

    from PIL import Image as _Image

    from app.database import supabase

    model = model_slug or os.getenv("GPT_IMAGE_MODEL", "openai/gpt-image-2")
    key = os.getenv("OPENAI_API_KEY")
    if not key:
        raise PermanentUpstreamError(
            "OPENAI_API_KEY missing — required by the gpt-image models"
        )

    # Header read only — the source URL is already public, so it goes to the
    # model untouched. We just need its shape to pick the ratio and to hand the
    # caller back the size it passed in.
    with httpx.Client(timeout=60) as client:
        src = _Image.open(_io.BytesIO(client.get(image_url).content), formats=PHOTO_FORMATS)
        src_size = src.size

    ar = src_size[0] / src_size[1]
    ratio = min(GPT_IMAGE_RATIOS, key=lambda r: abs(GPT_IMAGE_RATIOS[r] - ar))

    input_data = {
        "prompt": prompt,
        "input_images": [image_url],
        "aspect_ratio": ratio,
        "quality": os.getenv("GPT_IMAGE_QUALITY", "high"),
        "output_format": "png",
        "number_of_images": 1,
        "openai_api_key": key,
    }
    # gpt-image-2 has no input_fidelity input; 1.5 and 1 do.
    if "gpt-image-2" not in model:
        input_data["input_fidelity"] = os.getenv("GPT_IMAGE_FIDELITY", "high")

    logger.info(f"{model} edit ({src_size}, aspect_ratio={ratio})")
    out_url = run_model_prediction(model, input_data)

    with httpx.Client(timeout=180) as client:
        out = _Image.open(_io.BytesIO(client.get(out_url).content), formats=PHOTO_FORMATS).convert("RGB")
    if out.size != src_size:
        out = out.resize(src_size, _Image.LANCZOS)
    buf = _io.BytesIO()
    out.save(buf, "PNG")
    final_path = f"debug-composites/gptout-{_uuid.uuid4()}.png"
    supabase.storage.from_("renders").upload(
        final_path, buf.getvalue(), {"content-type": "image/png"}
    )
    return supabase.storage.from_("renders").get_public_url(final_path)


def run_nano_banana(model_slug: str, image_url: str, prompt: str) -> str:
    """Google nano-banana family edit (glass pass or finish pass). Schema per the
    bake-off harness: image_input is a LIST, no seed input (stochastic per call).
    Official models → named endpoint."""
    input_data = {
        "prompt": prompt,
        "image_input": [image_url],
        "output_format": "jpg",
    }
    logger.info(f"{model_slug} edit")
    return run_model_prediction(model_slug, input_data)


def run_topaz_upscale(image_url: str) -> str:
    """Topaz CGI 2x upscale — the final fidelity step (bake-off: drift 0.014,
    crispest output, adds no hallucination). Returns the Replicate delivery URL;
    caller MUST download + re-upload (delivery URLs expire)."""
    return run_model_prediction(
        "topazlabs/image-upscale",
        {
            "image": image_url,
            "enhance_model": os.getenv("TOPAZ_MODEL", "CGI"),
            "upscale_factor": "2x",
        },
    )


# Realism-only prompt for the light polish. Deliberately says NOTHING about the
# configuration (panel count, doors, materials) — at low prompt_strength the
# model barely renoises, so config is preserved from the composite pixels; the
# prompt only nudges toward a photographic look, not a redesign.
POLISH_PROMPT = (
    "a professional real-estate photograph of a glass sunroom addition on a house, "
    "photorealistic, natural outdoor daylight, crisp clear reflective glass reflecting "
    "the sky and yard, real anodized aluminum framing, subtle realistic shadows, "
    "sharp focus, high detail, no text"
)


# flux-dev takes a fixed aspect_ratio enum (NOT "match_input_image" — kontext-only).
_FLUX_ASPECTS = {
    "1:1": 1.0, "16:9": 16 / 9, "21:9": 21 / 9, "3:2": 3 / 2, "2:3": 2 / 3,
    "4:5": 4 / 5, "5:4": 5 / 4, "3:4": 3 / 4, "4:3": 4 / 3, "9:16": 9 / 16, "9:21": 9 / 21,
}


def _nearest_flux_aspect(image_url: str) -> str:
    """Map the composite's real aspect to the closest allowed flux enum, so the
    polished output keeps the photo's proportions (composite_masked resizes the
    result back to the base photo, which would squish a mismatched aspect)."""
    try:
        with httpx.Client(timeout=30) as client:
            resp = client.get(image_url)
            resp.raise_for_status()
        w, h = Image.open(io.BytesIO(resp.content)).size
        return min(_FLUX_ASPECTS, key=lambda k: abs(_FLUX_ASPECTS[k] - w / h))
    except Exception as e:
        logger.warning(f"polish aspect detect failed ({e}) — defaulting 4:3")
        return "4:3"


def run_flux_polish(
    image_url: str, seed: int | None = None, strength: float | None = None
) -> str:
    """Light img2img realism polish for the HYBRID path (FLUX_REPAINT_MODE=photoreal
    with FLUX_POLISH=true).

    Runs flux-dev in img2img over the already-geometrically-EXACT 3D composite at
    a LOW prompt_strength: the model barely renoises, so the configured panels,
    doors, and dimensions survive in the pixels while it adds the photographic
    realism the CGI can't cheaply fake — real reflective glass, material texture,
    softened CGI edges, film grain. The composite stays the source of truth; this
    is a polish, not a repaint.

    prompt_strength is the denoise knob (0 = untouched, 1 = fully reimagined).
    ~0.2-0.3 is the realism-without-redesign band — push it UP for more realism,
    DOWN if any pane/config drifts. All knobs are env-tunable so we can sweep
    without a code change. flux-dev is an official BFL model → named endpoint.
    """
    model = os.getenv("FLUX_POLISH_MODEL", "black-forest-labs/flux-dev")
    if strength is None:
        strength = float(os.getenv("FLUX_POLISH_STRENGTH", "0.25"))

    input_data = {
        "prompt":              POLISH_PROMPT,
        "image":               image_url,
        "prompt_strength":     strength,
        "aspect_ratio":        _nearest_flux_aspect(image_url),
        "num_inference_steps": int(os.getenv("FLUX_POLISH_STEPS", "30")),
        "guidance":            float(os.getenv("FLUX_POLISH_GUIDANCE", "3")),
        "output_format":       "jpg",
        "output_quality":      95,
    }
    if seed is not None:
        input_data["seed"] = seed

    logger.info(f"{model} polish img2img, prompt_strength={strength}, seed={seed}")
    return run_model_prediction(model, input_data)


def run_flux_kontext(input_image_url: str, instruction: str, seed: int | None = None) -> str:
    """FLUX.1 Kontext — instruction-based image EDITING (FLUX_REPAINT_MODE=kontext).

    The 3D composite goes in as an ACTUAL IMAGE and the model restyles it
    photoreal while preserving what it sees — so material identity (glass vs
    solid vs screen, transoms, door position) survives in the pixel domain
    instead of being squeezed through a semantics-free canny edge map and
    re-guessed from text. This is the architectural fix for config drift.

    FLUX_KONTEXT_MODEL: black-forest-labs/flux-kontext-pro (default, best quality)
    or flux-kontext-dev (open-weight; the LoRA path — flux-kontext-dev-lora runs
    paired-trained finetunes). Official models → named endpoint.
    """
    model = os.getenv("FLUX_KONTEXT_MODEL", "black-forest-labs/flux-kontext-pro")

    input_data = {
        "prompt":        instruction,
        "input_image":   input_image_url,
        "aspect_ratio":  "match_input_image",
        "output_format": "jpg",
    }
    if "kontext-dev" in model:
        input_data["guidance"] = float(os.getenv("FLUX_KONTEXT_GUIDANCE", "2.5"))
        input_data["output_quality"] = 95
    # Paired-LoRA path: flux-kontext-dev-lora loads a trained LoRA from a public
    # URL (HF resolve link) and blends it at lora_strength. Set via .env so the
    # checkpoint / strength can be swapped without a code change. No URL → behaves
    # as plain kontext-dev.
    if "dev-lora" in model:
        lora_url = os.getenv("FLUX_KONTEXT_LORA_WEIGHTS", "").strip()
        if lora_url:
            input_data["lora_weights"] = lora_url
            input_data["lora_strength"] = float(
                os.getenv("FLUX_KONTEXT_LORA_STRENGTH", "1.0")
            )
    if seed is not None:
        input_data["seed"] = seed

    logger.info(f"{model} edit (kontext mode), seed={seed}")
    return run_model_prediction(model, input_data)
