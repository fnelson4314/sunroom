"""Can the HOUSE's siding colour be read off the photo? Free, no AI.

    python tools/siding_sample.py [--all]

Step 1 of the siding-match plan. For every saved design with a house photo
and a capture, it samples the house wall in two strips BESIDE the first
four plotted points (on every capture shape those four sit on the house where
the room attaches), finds the dominant colour, and writes ONE sheet:

    tools/siding_output/siding_sheet.html   automatic samples
    tools/siding_output/siding_tap.html     tap-to-pick test (open it, tap
                                            the siding on each photo)

    python tools/siding_sample.py --correct <siding_tap_results.json>

writes siding_output/siding_correct.html: each tap, shade-corrected against
the white trim found near it (see shade_correct).

    python tools/siding_sample.py --render <siding_tap_results.json> [ids...]

needs the local renderer (port 3001). For each vinyl/hardieboard job it
renders today's composite, the composite with the corrected colour on the
siding, and a magenta probe to find the kneewall pixels, then writes
siding_output/siding_render.html with the colour that actually LANDED there.

    python tools/siding_sample.py --ai <taps.json> ids... [--brick ids...]

COSTS CREDITS: one gpt-image-2 edit per id. The live generate path without the
database: calibrated composite -> the real build_gpt_instruction (fed the
renderer's own visible walls, door spots and roof flags) -> gpt-image-2 ->
re-lock onto the photo through the grown structure mask + shadow. Writes NO
row; only the composites go to the bucket (the model needs a URL). --brick ids
render exactly as today: no colour, unchanged prompt.

Each card: the photo with the plotted area (white) and the sampled strips
(magenta) outlined, the swatch, the hex,
the nearest siding colour name, how much of the strip agreed on that colour,
whether the two sides agree (the confidence signal), and a brick hint. Default is the designs with a vinyl or hardieboard
kneewall; --all adds every other design (useful: brick houses mostly sold
with the white panel kneewall, so that is where the brick cases are).

The sheet embeds customer house photos. Its folder is gitignored; keep it
off the repo and off any published page.

Why not ask the AI: perceiving the material and then deciding is the shape
the old siding clause failed on (CLAUDE.md, "Composite colour"). This is
plain pixel statistics, and the rep confirms the result.
"""
import base64
import io
import json
import sys
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.database import supabase  # noqa: E402

OUT = Path(__file__).resolve().parent / "siding_output"

def to_lab(rgb):
    """sRGB 0-255 (N,3) -> CIE Lab (N,3), D65."""
    c = rgb / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    xyz = c @ np.array([[0.4124, 0.3576, 0.1805],
                        [0.2126, 0.7152, 0.0722],
                        [0.0193, 0.1192, 0.9505]]).T
    xyz /= np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[:, 1] - 16,
                     500 * (f[:, 0] - f[:, 1]),
                     200 * (f[:, 1] - f[:, 2])], 1)


def hex_rgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)


def side_strips(quad):
    """Two strips of house wall BESIDE the plotted area, on its own plane.

    Inside the four points is the worst place to look: it is the patio the
    room will cover (furniture, umbrellas, doors, windows), or an existing
    porch. Beside it, the siding usually runs on. Each strip is half the
    area's width, and spans 10%..75% of its height: lower is fences and
    furniture, higher is the eave and roof.
    """
    tl, tr, br, bl = quad
    left_top, left_bot = tl + (bl - tl) * 0.10, tl + (bl - tl) * 0.75
    right_top, right_bot = tr + (br - tr) * 0.10, tr + (br - tr) * 0.75
    wl, wr = (tr - tl) * 0.5, (br - bl) * 0.5
    return [np.array([left_top - wl, left_top, left_bot, left_bot - wr]),
            np.array([right_top, right_top + wl, right_bot + wr, right_bot])]


def dominant(arr, poly):
    """(rgb, agreeing pixel count, masked pixel count) for one polygon."""
    m = Image.new("L", (arr.shape[1], arr.shape[0]), 0)
    ImageDraw.Draw(m).polygon([tuple(p) for p in poly], fill=255)
    px = arr[np.asarray(m) > 0]
    if len(px) < 150:
        return None
    lab = to_lab(px)
    keep = (lab[:, 0] > 25) & (lab[:, 0] < 97)
    if keep.sum() < 100:
        return None
    px, lab = px[keep], lab[keep]
    q = np.floor(lab / [8, 4, 4]).astype(int)
    _, inv, counts = np.unique(q, axis=0, return_inverse=True,
                               return_counts=True)
    centre = lab[inv.ravel() == counts.argmax()].mean(0)
    near = np.linalg.norm(lab - centre, axis=1) < 10
    return np.median(px[near], 0), near.sum(), keep.size


def sample(img, quad):
    """Dominant house-wall colour beside `quad` (pixel coords).

    Returns (rgb, coverage, brick_hint, texture, sides_agree, strips) or None.
    """
    arr = np.asarray(img, float)
    strips = side_strips(quad)
    sides = [dominant(arr, s) for s in strips]
    got = [s for s in sides if s is not None]
    if not got:
        return None
    # Both sides agreeing is the confidence signal: a fence or a tree on one
    # side will not match the siding on the other.
    agree = (len(got) == 2 and np.linalg.norm(
        to_lab(got[0][0][None])[0] - to_lab(got[1][0][None])[0]) < 12)
    best = max(got, key=lambda s: s[1])
    rgb = best[0]
    coverage = best[1] / best[2]
    mask = np.zeros(arr.shape[:2], bool)
    for s in strips:
        m = Image.new("L", img.size, 0)
        ImageDraw.Draw(m).polygon([tuple(p) for p in s], fill=255)
        mask |= np.asarray(m) > 0
    L, a, b = to_lab(rgb[None])[0]
    hue = np.degrees(np.arctan2(b, a))
    chroma = np.hypot(a, b)
    gray = arr.mean(2)
    hp = np.abs(gray - np.asarray(Image.fromarray(gray.astype(np.uint8))
                                  .resize((img.width // 4, img.height // 4))
                                  .resize(img.size), float))
    texture = float(hp[mask].mean()) if mask.any() else 0.0
    brick = chroma > 14 and -10 < hue < 70 and a > 9
    return rgb, coverage, brick, texture, agree, strips


def nearest_name(rgb):
    # The prompt's own list, so the sheet names a colour the way the AI is told it.
    from app.prompt_builder import siding_name
    return siding_name("#%02X%02X%02X" % tuple(int(round(v)) for v in rgb))


def card(row, img, quad, res):
    thumb = img.copy()
    d = ImageDraw.Draw(thumb)
    for s in (res[5] if res else []):
        d.polygon([tuple(p) for p in s], outline=(255, 0, 200), width=3)
    d.polygon([tuple(p) for p in quad], outline=(255, 255, 255),
                                  width=3)
    thumb.thumbnail((420, 420))
    buf = io.BytesIO()
    thumb.save(buf, "JPEG", quality=78)
    src = base64.b64encode(buf.getvalue()).decode()
    meta = f"{row['id'][:8]} · {row['kw']} · {row['rs'] or '?'}"
    if res is None:
        body = "<p class=bad>Not enough wall to sample.</p>"
    else:
        rgb, cov, brick, tex, agree, _ = res
        hx = "#%02X%02X%02X" % tuple(int(v) for v in rgb)
        flag = "<b class=brick>Looks like brick</b>" if brick else ""
        body = (f"<div class=sw style='background:{hx}'></div>"
                f"<p><b>{nearest_name(rgb)}</b> {hx}<br>"
                f"{cov:.0%} of the strip agrees · texture {tex:.1f}<br>"
                f"{'Both sides agree' if agree else '<b class=bad>Sides disagree</b>'}"
                f" {flag}</p>")
    return (f"<div class=card><img src='data:image/jpeg;base64,{src}'>"
            f"<div class=info><p class=meta>{meta}</p>{body}"
            f"<p class=you>Right? ☐ yes ☐ no ☐ brick/stone</p></div></div>")


def tap_item(row, img, res):
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85)
    return {"id": row["id"][:8], "kw": row["kw"],
            "auto": None if res is None else
            "#%02X%02X%02X" % tuple(int(v) for v in res[0]),
            "src": base64.b64encode(buf.getvalue()).decode()}


def tap_page(items):
    """The tap-to-pick test: what the rep would do in the app, on the saved
    photos. The colour is taken from a small patch around the tap, in the
    browser, the same way the app would do it on the rep's device."""
    from app.prompt_builder import SIDING_NAMES
    return TAP_HTML.replace("__ITEMS__", json.dumps(items)).replace(
        "__NAMES__", json.dumps(SIDING_NAMES))


TAP_HTML = r"""<!doctype html><meta charset=utf-8><title>Siding tap test</title>
<style>
body{font:15px system-ui;background:#f4f3ef;margin:16px;color:#1b232e}
.bar{position:sticky;top:0;background:#f4f3ef;padding:8px 0;z-index:2;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
button{font:inherit;padding:6px 12px;border-radius:6px;border:1px solid #888;background:#fff;cursor:pointer}
.grid{display:flex;flex-wrap:wrap;gap:14px}
.card{background:#fff;border:1px solid #ddd;border-radius:8px;width:460px;overflow:hidden}
.ph{position:relative;cursor:crosshair}.ph canvas{width:100%;display:block}
.dot{position:absolute;width:18px;height:18px;margin:-9px 0 0 -9px;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 2px #000;pointer-events:none}
.info{padding:10px 12px}.meta{color:#666;margin:0 0 8px}
.row{display:flex;gap:10px;align-items:center}
.sw{width:70px;height:52px;border-radius:6px;border:1px solid #0003}
.lap{width:120px;height:52px;border-radius:6px;border:1px solid #0003}
.lbl{font-size:12px;color:#666}.on{background:#a3341c;color:#fff;border-color:#a3341c}
</style>
<div class=bar><b>Tap a SUNLIT patch of siding on each photo.</b>
<span id=count></span><button onclick=dl()>Download results</button>
<button onclick=cp()>Copy results</button></div>
<div class=grid id=grid></div>
<script>
const ITEMS=__ITEMS__, NAMES=__NAMES__, R=10, KEY='sidingTap';
let res={};try{res=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(res))}catch(e){};count()};
const count=()=>{const n=Object.keys(res).length;document.getElementById('count').textContent=n+' of '+ITEMS.length+' done'};
function lab([r,g,b]){const f=c=>(c/=255)>.04045?((c+.055)/1.055)**2.4:c/12.92;
 [r,g,b]=[f(r),f(g),f(b)];let x=(r*.4124+g*.3576+b*.1805)/.95047,y=r*.2126+g*.7152+b*.0722,z=(r*.0193+g*.1192+b*.9505)/1.08883;
 const h=t=>t>.008856?Math.cbrt(t):7.787*t+16/116;[x,y,z]=[h(x),h(y),h(z)];return[116*y-16,500*(x-y),200*(y-z)]}
const NL=Object.entries(NAMES).map(([n,h])=>[n,lab([1,3,5].map(i=>parseInt(h.slice(i,i+2),16)))]);
const name=rgb=>{const L=lab(rgb);return NL.reduce((a,b)=>Math.hypot(...b[1].map((v,i)=>v-L[i]))<Math.hypot(...a[1].map((v,i)=>v-L[i]))?b:a)[0]};
const hex=c=>'#'+c.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('').toUpperCase();
// Patch median, with the darkest and brightest 20% dropped: a lap course's
// shadow line and a glint are not the siding's colour.
function patch(ctx,x,y){const d=ctx.getImageData(x-R,y-R,2*R+1,2*R+1).data,p=[];
 for(let i=0;i<d.length;i+=4)p.push([d[i],d[i+1],d[i+2]]);
 p.sort((a,b)=>(a[0]*.3+a[1]*.59+a[2]*.11)-(b[0]*.3+b[1]*.59+b[2]*.11));
 const k=p.slice(Math.floor(p.length*.2),Math.ceil(p.length*.8));
 return [0,1,2].map(c=>{const v=k.map(q=>q[c]).sort((a,b)=>a-b);return v[v.length>>1]})}
function show(card,it){const r=res[it.id],out=card.querySelector('.out'),dot=card.querySelector('.dot');
 card.querySelector('.brk').classList.toggle('on',!!(r&&r.brick));
 if(!r||r.brick){dot.style.display='none';out.innerHTML=r&&r.brick?'<b>Brick / stone: kneewall stays white</b>':'Not tapped yet';return}
 dot.style.display='block';dot.style.left=(r.x/it.w*100)+'%';dot.style.top=(r.y/it.h*100)+'%';
 const lap=`repeating-linear-gradient(180deg,${r.hex} 0 13px,#0004 13px 15px)`;
 out.innerHTML=`<div class=row><div><div class=sw style="background:${r.hex}"></div><div class=lbl>tapped</div></div>
 <div><div class=lap style="background:${lap}"></div><div class=lbl>as lap siding</div></div>
 <div><div class=sw style="background:${it.auto||'#fff'}"></div><div class=lbl>automatic</div></div></div>
 <p><b>${r.name}</b> ${r.hex}</p>`}
const grid=document.getElementById('grid');
ITEMS.forEach(it=>{const card=document.createElement('div');card.className='card';
 card.innerHTML=`<div class=ph><canvas></canvas><div class=dot style="display:none"></div></div>
 <div class=info><p class=meta>${it.id} · ${it.kw}</p><div class=out></div>
 <p><button class=brk>Brick / stone</button> <button class=clr>Clear</button></p></div>`;
 grid.appendChild(card);const cv=card.querySelector('canvas'),ctx=cv.getContext('2d',{willReadFrequently:true}),im=new Image();
 im.onload=()=>{cv.width=it.w=im.width;cv.height=it.h=im.height;ctx.drawImage(im,0,0);show(card,it)};
 im.src='data:image/jpeg;base64,'+it.src;
 cv.onclick=e=>{const b=cv.getBoundingClientRect(),x=Math.round((e.clientX-b.left)/b.width*cv.width),y=Math.round((e.clientY-b.top)/b.height*cv.height);
  const c=patch(ctx,x,y);res[it.id]={x,y,hex:hex(c),name:name(c),auto:it.auto,kw:it.kw};save();show(card,it)};
 card.querySelector('.brk').onclick=()=>{res[it.id]={brick:true,kw:it.kw};save();show(card,it)};
 card.querySelector('.clr').onclick=()=>{delete res[it.id];save();show(card,it)}});
count();
const text=()=>JSON.stringify(res,null,1);
function dl(){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text()],{type:'application/json'}));a.download='siding_tap_results.json';a.click()}
function cp(){navigator.clipboard.writeText(text()).then(()=>alert('Copied'),()=>prompt('Copy this:',text()))}
</script>"""


TRIM_WHITE = np.array([238.0, 238.0, 234.0])  # what painted white trim is


def lin(c):
    c = np.asarray(c, float) / 255
    return np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)


def srgb(c):
    c = np.clip(c, 0, 1)
    return 255 * np.where(c > 0.0031308, 1.055 * c ** (1 / 2.4) - 0.055,
                          12.92 * c)


def find_trim(arr, x, y, min_l, radius=110):
    """The white trim nearest the tap: window casing, corner boards, soffit.

    The brightest near-neutral pixels within `radius`. Returns (rgb, (x, y))
    or None when nothing near the tap is neutral and clearly brighter than
    the siding (a white house, or no trim in reach).
    """
    h, w = arr.shape[:2]
    x0, x1 = max(0, x - radius), min(w, x + radius)
    y0, y1 = max(0, y - radius), min(h, y + radius)
    win = arr[y0:y1, x0:x1].reshape(-1, 3)
    lab = to_lab(win)
    # A tint is allowed (shade lights trim blue), but it must be clearly lighter
    # than the siding, or a grey wall is taken as its own trim. Mirrors
    # utils/sidingColor.ts findTrim.
    # Shade only turns white BLUE, so a blue tint is still trim; any other
    # tint is not (the pink house).
    blue = (np.abs(lab[:, 1]) < 6) & (lab[:, 2] < 0) & (lab[:, 2] > -25)
    neutral = ((np.hypot(lab[:, 1], lab[:, 2]) < 8) | blue) & (lab[:, 0] > min_l)
    if neutral.sum() < 30:
        return None
    L = lab[:, 0]
    cut = np.percentile(L[neutral], 95)
    pick = neutral & (L >= cut) & (L < 99.5)  # 99.5+: blown, carries no colour
    if pick.sum() < 10:
        return None
    rgb = np.median(win[pick], 0)
    i = np.flatnonzero(pick)[len(np.flatnonzero(pick)) // 2]
    return rgb, (x0 + i % (x1 - x0), y0 + i // (x1 - x0))


def shade_correct(siding, trim):
    """Siding colour as if lit like the trim is painted: divide out the
    light (shade, blue sky cast) using the trim as the white reference, in
    linear light. This is the same relationship the renderer keeps: its
    tone-match lands the room's white frames on the photo's whites."""
    return srgb(lin(siding) / np.maximum(lin(trim), 1e-4) * lin(TRIM_WHITE))


def correct_page(results_path):
    taps = json.loads(Path(results_path).read_text(encoding="utf-8"))
    rows = (supabase.table("configurations")
            .select("id,house_photo_url").execute().data)
    url = {r["id"][:8]: r["house_photo_url"] for r in rows}
    cards = []
    for sid, t in taps.items():
        if t.get("brick") or sid not in url:
            continue
        img = Image.open(io.BytesIO(urllib.request.urlopen(
            url[sid], timeout=30).read())).convert("RGB")
        img.thumbnail((900, 900))
        arr = np.asarray(img, float)
        siding = hex_rgb(t["hex"])
        tr = find_trim(arr, t["x"], t["y"], to_lab(siding[None])[0][0] + 8)
        crop = img.copy()
        d = ImageDraw.Draw(crop)
        d.ellipse([t["x"] - 9, t["y"] - 9, t["x"] + 9, t["y"] + 9],
                  outline=(255, 0, 200), width=3)
        if tr:
            fixed = shade_correct(siding, tr[0])
            tx, ty = tr[1]
            d.rectangle([tx - 8, ty - 8, tx + 8, ty + 8], outline=(0, 200, 255),
                        width=3)
            trim_hex = "#%02X%02X%02X" % tuple(int(v) for v in tr[0])
            fixed_hex = "#%02X%02X%02X" % tuple(int(v) for v in fixed)
            note = f"trim {trim_hex} → corrected <b>{nearest_name(fixed)}</b> {fixed_hex}"
        else:
            fixed_hex, trim_hex = t["hex"], None
            note = "<b class=bad>No white trim near the tap</b>"
        crop = crop.crop((max(0, t["x"] - 230), max(0, t["y"] - 170),
                          min(img.width, t["x"] + 230),
                          min(img.height, t["y"] + 170)))
        buf = io.BytesIO()
        crop.save(buf, "JPEG", quality=82)
        sw = lambda c, l: (f"<div><div class=sw style='background:{c}'></div>"
                           f"<div class=lbl>{l}</div></div>")
        cards.append(
            f"<div class=card><img src='data:image/jpeg;base64,"
            f"{base64.b64encode(buf.getvalue()).decode()}'><div class=info>"
            f"<p class=meta>{sid} · {t['kw']}</p><div class=row>"
            + sw(t["hex"], "as tapped")
            + (sw(trim_hex, "trim found") if trim_hex else "")
            + sw(fixed_hex, "corrected")
            + f"</div><p>{note}</p></div></div>")
        print(sid, t["hex"], "->", fixed_hex, "" if tr else "(no trim)")
    OUT.mkdir(exist_ok=True)
    (OUT / "siding_correct.html").write_text(f"""<!doctype html><meta charset=utf-8>
<title>Siding shade correction</title><style>body{{font:15px system-ui;background:#f4f3ef;margin:16px}}
.grid{{display:flex;flex-wrap:wrap;gap:14px}}.card{{background:#fff;border:1px solid #ddd;border-radius:8px;width:460px;overflow:hidden}}
.card img{{width:100%;display:block}}.info{{padding:10px 12px}}.meta{{color:#666;margin:0 0 8px}}
.row{{display:flex;gap:10px}}.sw{{width:80px;height:56px;border-radius:6px;border:1px solid #0003}}
.lbl{{font-size:12px;color:#666}}.bad{{color:#a3341c}}</style>
<h1>Shade correction against the white trim</h1><p>Magenta circle = your tap. Blue square = the
white trim the tool found near it. Corrected = the siding colour with the shade divided out using
that trim as white.</p><div class=grid>{''.join(cards)}</div>""", encoding="utf-8")
    print("wrote", OUT / "siding_correct.html")


def _corrected(url, tap):
    img = Image.open(io.BytesIO(urllib.request.urlopen(url, timeout=30)
                                .read())).convert("RGB")
    img.thumbnail((900, 900))
    siding = hex_rgb(tap["hex"])
    tr = find_trim(np.asarray(img, float), tap["x"], tap["y"],
                   to_lab(siding[None])[0][0] + 8)
    return shade_correct(siding, tr[0]) if tr else siding


HX = lambda c: "#%02X%02X%02X" % tuple(int(round(v)) for v in c)


def _img(j):
    return np.asarray(Image.open(io.BytesIO(base64.b64decode(
        j["composite"]))).convert("RGB"), float)


def _de(a, b):
    return float(np.linalg.norm(to_lab(a[None])[0] - to_lab(b[None])[0]))


def calibrated_render(payload, target):
    """Render with the siding at `target` and measure where it landed.

    The lighting lifts and warms what it is given (ΔE 12-19 on mid colours).
    That used to be corrected HERE, by rendering twice; scene.html's
    correctSiding now does it inside the one render, so this just measures it:
    today's composite, a magenta probe (whose pixels ARE the siding), and the
    target. Returns (default_json, final_json, landed, landed, siding_px).
    """
    from tools.comp_harness import RENDERER
    import httpx

    def go(val):
        r = httpx.post(f"{RENDERER}/render", timeout=240,
                       json=dict(payload, sidingHex=val) if val else payload)
        r.raise_for_status()
        return r.json()

    dj, mj, pj = go(None), go(HX(target)), go("#FF00FF")
    d, m, pr = _img(dj), _img(mj), _img(pj)
    mask = ((d[..., 1] - pr[..., 1]) > 60) & ((pr[..., 0] - pr[..., 1]) > 60)
    n = int(mask.sum())
    if n <= 50:
        return dj, mj, None, None, n
    landed = np.median(m[mask], 0)
    return dj, mj, landed, landed, n


def render_page(results_path, only):
    from tools.comp_harness import build_payload

    taps = json.loads(Path(results_path).read_text(encoding="utf-8"))
    rows = (supabase.table("configurations")
            .select("id,house_photo_url").execute().data)
    full = {r["id"][:8]: r for r in rows}
    hx = HX
    cards = []
    for sid, t in taps.items():
        if t.get("brick") or t["kw"] not in ("vinyl", "hardieboard"):
            continue
        if only and sid not in only:
            continue
        row = full[sid]
        target = _corrected(row["house_photo_url"], t)
        payload, _ = build_payload(row["id"])
        dj, mj, first, landed, n = calibrated_render(payload, target)
        d, m = _img(dj), _img(mj)
        dE = _de
        de = None if landed is None else dE(landed, target)
        def b64(a, w=620):
            im = Image.fromarray(a.astype(np.uint8))
            im.thumbnail((w, w))
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=84)
            return base64.b64encode(buf.getvalue()).decode()
        sw = lambda c, l: (f"<div><div class=sw style='background:{c}'></div>"
                           f"<div class=lbl>{l}</div></div>")
        cards.append(
            f"<div class=card><p class=meta>{sid} · {t['kw']} · {n} siding px</p>"
            f"<div class=pair><figure><img src='data:image/jpeg;base64,{b64(d)}'>"
            f"<figcaption>Today</figcaption></figure><figure>"
            f"<img src='data:image/jpeg;base64,{b64(m)}'>"
            f"<figcaption>Matched to the house</figcaption></figure></div>"
            f"<div class=row>{sw(t['hex'], 'tapped')}{sw(hx(target), 'corrected (target)')}"
            + (sw(hx(landed), 'landed in picture') if landed is not None else "")
            + f"</div><p>{'' if de is None else f'Sent vs landed: ΔE {de:.1f}'}</p></div>")
        print(sid, "target", hx(target),
              "pass1", None if first is None else f"{hx(first)} dE {dE(first, target):.1f}",
              "pass2", None if landed is None else f"{hx(landed)} dE {de:.1f}")
    OUT.mkdir(exist_ok=True)
    (OUT / "siding_render.html").write_text(f"""<!doctype html><meta charset=utf-8>
<title>Siding render test</title><style>body{{font:15px system-ui;background:#f4f3ef;margin:16px}}
.card{{background:#fff;border:1px solid #ddd;border-radius:8px;padding:12px;margin-bottom:16px}}
.pair{{display:flex;gap:10px;flex-wrap:wrap}}figure{{margin:0;flex:1;min-width:300px}}
figure img{{width:100%;display:block;border-radius:4px}}figcaption{{color:#666;font-size:13px}}
.row{{display:flex;gap:10px;margin-top:8px}}.sw{{width:80px;height:50px;border-radius:6px;border:1px solid #0003}}
.lbl{{font-size:12px;color:#666}}.meta{{color:#666;margin:0 0 8px}}</style>
<h1>Kneewall siding matched to the house (free composites, no AI)</h1>
<p>The composite is the 3D picture the AI paints over. ΔE under ~5 is hard to tell apart;
over ~10 is a different colour.</p>{''.join(cards)}""", encoding="utf-8")
    print("wrote", OUT / "siding_render.html")


def ai_page(results_path, ids, brick_ids):
    from tools.comp_harness import RENDERER, build_payload
    from app.prompt_builder import build_gpt_instruction
    from app.replicate_service import (composite_bytes_masked, prepare_render_mask,
                                       run_gpt_image, union_masks)
    import httpx
    import uuid

    taps = json.loads(Path(results_path).read_text(encoding="utf-8"))
    rows = (supabase.table("configurations")
            .select("id,house_photo_url").execute().data)
    full = {r["id"][:8]: r for r in rows}
    OUT.mkdir(exist_ok=True)
    for sid in ids + brick_ids:
        brick = sid in brick_ids
        row = full[sid]
        payload, _ = build_payload(row["id"])
        if payload.get("keepRegions"):
            print(sid, "has keep regions; skipping (not pasted back here)")
            continue
        target = name = None
        if brick:
            r = httpx.post(f"{RENDERER}/render", timeout=240, json=payload)
            r.raise_for_status()
            j = r.json()
        else:
            target = _corrected(row["house_photo_url"], taps[sid])
            _, j, _, landed, _ = calibrated_render(payload, target)
            name = nearest_name(target)
        comp = base64.b64decode(j["composite"])
        # The colour on every wall, the way the app sends it, so the REAL
        # prompt builder names it.
        walls = json.loads(payload["wallData"])
        if target is not None:
            walls = [dict(w, sidingHex=HX(target)) for w in walls]
        prompt = build_gpt_instruction(
            wall_system=payload["wallSystem"], wall_color=payload["wallColor"],
            wall_data=json.dumps(walls), roof_style=payload["roofStyle"],
            roof_visible=j.get("roofVisible"), visible_walls=j.get("visibleWalls"),
            door_spots=j.get("doorSpots"), cover_posts=j.get("coverPosts"))
        path = f"debug-composites/siding-test-{uuid.uuid4()}.jpg"
        supabase.storage.from_("renders").upload(path, comp, {"content-type": "image/jpeg"})
        try:
            out_url = run_gpt_image(
                supabase.storage.from_("renders").get_public_url(path), prompt)
        except Exception as e:
            print(sid, "FAILED", e)
            continue
        raw = httpx.get(out_url, timeout=180).content
        lock, _ = prepare_render_mask(base64.b64decode(j["mask"]))
        if j.get("shadowMask"):
            lock = union_masks(lock, base64.b64decode(j["shadowMask"]))
        photo = base64.b64decode(payload["photoBase64"])
        final = composite_bytes_masked(raw, photo, lock)
        (OUT / f"ai-{sid}.jpg").write_bytes(final)
        def b64(data, w=640):
            im = Image.open(io.BytesIO(data)).convert("RGB")
            im.thumbnail((w, w))
            buf = io.BytesIO()
            im.save(buf, "JPEG", quality=85)
            return base64.b64encode(buf.getvalue()).decode()
        fig = lambda d, c: (f"<figure><img src='data:image/jpeg;base64,{b64(d)}'>"
                            f"<figcaption>{c}</figcaption></figure>")
        label = ("BRICK: no colour sent, today's prompt" if brick else
                 f"matched: <b>{name}</b> <span class=sw style='background:{HX(target)}'></span> {HX(target)}")
        # One file per job, so a later run adds to the page instead of
        # replacing it (each card is a paid render).
        (OUT / f"ai-{sid}.card.html").write_text(
            f"<div class=card><p class=meta>{sid} · {label}</p><div class=pair>"
            + fig(photo, "House photo") + fig(comp, "3D composite sent to the AI")
            + fig(final, "AI render (what the app would ship)")
            + f"</div><details><summary>Prompt</summary><p>{prompt}</p></details></div>",
            encoding="utf-8")
        print(sid, "brick" if brick else f"{name} {HX(target)}", "done")
    OUT.mkdir(exist_ok=True)
    (OUT / "siding_ai.html").write_text(f"""<!doctype html><meta charset=utf-8>
<title>Siding AI test</title><style>body{{font:15px system-ui;background:#f4f3ef;margin:16px}}
.card{{background:#fff;border:1px solid #ddd;border-radius:8px;padding:12px;margin-bottom:16px}}
.pair{{display:flex;gap:10px;flex-wrap:wrap}}figure{{margin:0;flex:1;min-width:280px}}
figure img{{width:100%;display:block;border-radius:4px}}figcaption{{color:#666;font-size:13px}}
.sw{{display:inline-block;width:40px;height:16px;border-radius:3px;border:1px solid #0003;vertical-align:middle}}
.meta{{margin:0 0 8px}}details{{margin-top:8px;color:#444;font-size:13px}}</style>
<h1>Kneewall siding matched to the house: real gpt-image-2 renders</h1>
<p>Run locally. Nothing was written to any session; the app and its saved renders are untouched.</p>
{''.join(c.read_text(encoding="utf-8") for c in sorted(OUT.glob("ai-*.card.html"), key=lambda c: "BRICK" in c.read_text(encoding="utf-8")))}""", encoding="utf-8")
    print("wrote", OUT / "siding_ai.html")


def main():
    if "--ai" in sys.argv:
        i = sys.argv.index("--ai")
        rest = sys.argv[i + 2:]
        k = rest.index("--brick") if "--brick" in rest else len(rest)
        return ai_page(sys.argv[i + 1], rest[:k], rest[k + 1:])
    if "--render" in sys.argv:
        i = sys.argv.index("--render")
        return render_page(sys.argv[i + 1], set(sys.argv[i + 2:]))
    if "--correct" in sys.argv:
        return correct_page(sys.argv[sys.argv.index("--correct") + 1])
    want_all = "--all" in sys.argv
    rows = (supabase.table("configurations")
            .select("id,house_photo_url,draft_state").execute().data)
    cards, taps, matched, other = [], [], [], []
    for r in rows:
        ds = r.get("draft_state") or {}
        kw = ((ds.get("solidStyles") or {}).get("kneewall")
              or ds.get("kneewallSolidStyle") or "none")
        try:
            wc = json.loads((ds.get("_meta") or {}).get("wall_corners") or "{}")
        except Exception:
            wc = {}
        pts = wc.get("_6pt") or wc.get("_5pt") or wc.get("B")
        if not r.get("house_photo_url") or not pts or len(pts) < 4:
            continue
        item = {"id": r["id"], "url": r["house_photo_url"], "pts": pts[:4],
                "kw": kw, "rs": ds.get("roofStyle")}
        (matched if kw in ("vinyl", "hardieboard") else other).append(item)
    todo = matched + (other if want_all else [])
    for i, row in enumerate(todo):
        if i == len(matched):
            cards.append("<h2>Other designs (panel or no kneewall)</h2>")
        try:
            data = urllib.request.urlopen(row["url"], timeout=30).read()
            img = Image.open(io.BytesIO(data)).convert("RGB")
        except Exception as e:
            print(f"skip {row['id'][:8]}: {e}")
            continue
        img.thumbnail((900, 900))
        quad = np.array(row["pts"], float) * [img.width, img.height]
        res = sample(img, quad)
        cards.append(card(row, img, quad, res))
        taps.append(tap_item(row, img, res))
        print(f"{row['id'][:8]} {row['kw']:12} "
              + ("no sample" if res is None else
                 f"{nearest_name(res[0]):11} cov {res[1]:.0%}"
                 + ("" if res[4] else " SIDES-DIFFER")
                 + (" BRICK?" if res[2] else "")))
    OUT.mkdir(exist_ok=True)
    html = f"""<!doctype html><meta charset=utf-8><title>Siding samples</title>
<style>body{{font:15px system-ui;background:#f4f3ef;margin:16px;color:#1b232e}}
.grid{{display:flex;flex-wrap:wrap;gap:14px}}.card{{background:#fff;border:1px solid #ddd;
border-radius:8px;width:440px;overflow:hidden}}.card img{{width:100%;display:block}}
.info{{padding:10px 12px}}.sw{{float:right;width:84px;height:60px;border-radius:6px;
border:1px solid #0003}}.meta{{color:#666;margin:0 0 6px}}.brick{{color:#a3341c}}
.bad{{color:#a3341c}}.you{{color:#666;clear:both}}</style>
<h1>House siding samples</h1><p>White outline = the four plotted house points. Magenta =
the two strips beside them that were sampled. Swatch = their dominant colour. Designs with a vinyl or
hardieboard kneewall first.</p><div class=grid>{''.join(cards)}</div>"""
    (OUT / "siding_sheet.html").write_text(html, encoding="utf-8")
    print("wrote", OUT / "siding_sheet.html")
    (OUT / "siding_tap.html").write_text(tap_page(taps), encoding="utf-8")
    print("wrote", OUT / "siding_tap.html")


if __name__ == "__main__":
    main()
