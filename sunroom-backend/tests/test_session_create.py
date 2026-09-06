"""POST /sessions must accept a ROOF ONLY body — it has no product line.

The product line IS the wall system, and a patio cover has no walls, so Step 1
hides the picker and `generateBlockers` stops requiring it. `CreateSessionRequest`
still declared `product_line_id: str`, so FastAPI rejected the insert before it
reached any code — a bare 422 on the generate screen's "Save config" step, with
no detail the rep could act on.

It fires on the NORMAL path, not an edge case: previewing no longer creates a
row, so Configure -> Preview -> Generate arrives with no draft to PATCH and this
insert is what runs.

No network, no DB, no credits — the models are pure:

    python tests/test_session_create.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from pydantic import ValidationError  # noqa: E402

from app.routers.sessions import CreateSessionRequest  # noqa: E402

# A roof-only generate: dimensions and a price, no product line.
cover = CreateSessionRequest(
    selected_options=["roof-6in-white-studio"],
    house_photo_url="https://example.test/house.jpg",
    total_price=41250.0,
    draft_state={"roofStyle": "roof_only", "walls": []},
)
assert cover.product_line_id is None, cover.product_line_id
assert cover.draft_state["roofStyle"] == "roof_only"

# An explicit null is the same thing — expo-router drops an undefined param, so
# the frontend sends either shape depending on how it got here.
assert CreateSessionRequest(
    product_line_id=None, selected_options=[]
).product_line_id is None

# A walled session still carries its line, and nothing else got loosened: the
# model is extra="forbid" so a client cannot name its own owner.
walled = CreateSessionRequest(
    product_line_id="4a1c0f2e-0000-4000-8000-000000000000",
    selected_options=[],
)
assert walled.product_line_id.startswith("4a1c0f2e")

for bad in ({"salesperson_id": "someone-else"}, {"render_url": "x"}):
    try:
        CreateSessionRequest(selected_options=[], **bad)
    except ValidationError:
        pass
    else:
        raise AssertionError(f"extra={list(bad)[0]} should be forbidden")

# selected_options stays REQUIRED — the insert writes it straight to the column.
try:
    CreateSessionRequest(house_photo_url="x")
except ValidationError:
    pass
else:
    raise AssertionError("selected_options should still be required")

print("ok — a roof-only session inserts without a product line; extra= still forbidden")
