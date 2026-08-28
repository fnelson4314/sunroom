"""The customer's copy of the design — one public link, no login.

The rep texts this from the driveway. It is the ONLY unauthenticated route in
the API, so the rules it lives by are deliberate:

- **Reachable only by an unguessable token** (`secrets.token_urlsafe(24)`,
  ~192 bits) stored on the row. Never by session id: those appear in the app's
  own URLs and are handed around.
- **It answers HTML, not the session row.** A JSON endpoint would tempt the next
  person into "just add one more field", and the whole risk here is a field the
  customer should not see. This renders a fixed set — their own name, the
  render, the size and the price — and there is no code path from a token to
  anything else. No `salesperson_id`, no email, no notes (the private
  `deal_note` least of all), no draft_state, no checkpoints.
- **Revocable.** `DELETE /sessions/{id}/share` clears the token and the link
  dies. A share you cannot take back is not a share, it is a publication.

Server-rendered on purpose: the app's own web build sits behind a login gate, so
serving this from there would mean punching a hole in that gate for one route.
"""
import logging
import secrets
from html import escape

from fastapi import APIRouter, HTTPException
from fastapi.responses import HTMLResponse

from app.database import supabase

router = APIRouter()
logger = logging.getLogger(__name__)


def new_token() -> str:
    return secrets.token_urlsafe(24)


_PAGE = """<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Your Sunroom Design</title>
<style>
  :root {{ color-scheme: light; }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0; padding: 24px 16px 48px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #f5f6f8; color: #0b1b33;
  }}
  .wrap {{ max-width: 720px; margin: 0 auto; }}
  .card {{
    background: #fff; border-radius: 14px; padding: 20px;
    box-shadow: 0 1px 3px rgba(11,27,51,.12); margin-bottom: 16px;
  }}
  h1 {{ font-size: 22px; margin: 0 0 4px; }}
  .sub {{ color: #5b6b82; font-size: 14px; margin: 0; }}
  img {{ width: 100%; height: auto; border-radius: 10px; display: block; }}
  .price {{ font-size: 30px; font-weight: 700; margin: 4px 0 0;
            font-variant-numeric: tabular-nums; }}
  .label {{ text-transform: uppercase; letter-spacing: .06em; font-size: 11px;
            color: #5b6b82; font-weight: 700; }}
  .specs {{ display: flex; flex-wrap: wrap; gap: 20px; margin-top: 8px; }}
  .spec b {{ display: block; font-size: 18px; font-variant-numeric: tabular-nums; }}
  .spec span {{ font-size: 12px; color: #5b6b82; }}
  .foot {{ color: #7a879b; font-size: 12px; text-align: center; }}
</style>
</head><body><div class="wrap">
  <div class="card">
    <h1>{title}</h1>
    <p class="sub">Your sunroom design</p>
  </div>
  {image}
  {price}
  {specs}
  <p class="foot">This is a design preview, not a contract. The image is an
  artist's impression generated from your own photo.</p>
</div></body></html>"""


@router.get("/{token}", response_class=HTMLResponse)
def shared_design(token: str):
    """The public page. No auth, by design — see the module docstring."""
    if not token or len(token) < 16:
        raise HTTPException(status_code=404, detail="Not found")
    try:
        result = (
            supabase.table("configurations")
            # Named columns, never "*": this response leaves the building
            # unauthenticated, so what it can contain is fixed here.
            .select(
                "customer_name, session_name, render_url, total_price, "
                "width_ft, depth_ft, share_token"
            )
            .eq("share_token", token)
            .execute()
        )
    except Exception as e:
        # An un-migrated share_token column must not 500 a public URL.
        logger.warning(f"Share lookup failed ({e}) — run the migration")
        raise HTTPException(status_code=404, detail="Not found")

    if not result.data:
        raise HTTPException(status_code=404, detail="Not found")
    row = result.data[0]

    name = row.get("customer_name") or row.get("session_name") or "Your Design"
    render = row.get("render_url")
    price = row.get("total_price")
    w, d = row.get("width_ft"), row.get("depth_ft")

    image = (
        f'<div class="card"><img src="{escape(str(render), quote=True)}" '
        f'alt="Your sunroom design"></div>'
        if render
        else ""
    )
    price_html = (
        f'<div class="card"><div class="label">Estimated total</div>'
        f'<div class="price">${float(price):,.0f}</div></div>'
        if price
        else ""
    )
    specs = ""
    if w or d:
        parts = []
        if w:
            parts.append(f'<div class="spec"><b>{float(w):g} ft</b><span>Width</span></div>')
        if d:
            parts.append(f'<div class="spec"><b>{float(d):g} ft</b><span>Depth</span></div>')
        if w and d:
            parts.append(
                f'<div class="spec"><b>{float(w) * float(d):,.0f} sq ft</b>'
                f"<span>Area</span></div>"
            )
        specs = f'<div class="card"><div class="label">Size</div><div class="specs">{"".join(parts)}</div></div>'

    return HTMLResponse(
        _PAGE.format(title=escape(name), image=image, price=price_html, specs=specs)
    )
