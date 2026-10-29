"""The database client must not reuse a dead HTTP/2 connection.

postgrest-py opens one long-lived HTTP/2 connection; Supabase's edge closes it
while idle, and the next request failed with `httpx.RemoteProtocolError:
Server disconnected` -> a 500 (52 in 30h on 2026-10-28, live heartbeats and a
rep's draft save). database.py swaps in an HTTP/1.1 client. This pins that the
swap is what the table() calls actually send through, at the same URL with the
same key. No network: the send is intercepted.

Run: ./venv/Scripts/python.exe tests/test_db_http1.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("SUPABASE_URL", "https://ci.invalid")
os.environ.setdefault("SUPABASE_SERVICE_KEY", "ci-dummy-key")

import httpx  # noqa: E402

from app.database import supabase  # noqa: E402

seen = []


def fake_send(self, request, **kw):
    seen.append((self, request))
    raise httpx.ConnectError("intercepted")


httpx.Client.send = fake_send
try:
    supabase.table("configurations").select("id").limit(1).execute()
except httpx.ConnectError:
    pass

client, req = seen[0]
assert client is supabase.postgrest.session, "table() must go through the swapped client"
assert client._transport._pool._http2 is False, "the database client must speak HTTP/1.1"
assert str(req.url).endswith("/rest/v1/configurations?select=id&limit=1"), req.url
assert req.headers.get("apikey"), "the service key still rides on every request"
print("database: table() goes out over HTTP/1.1, same URL and key")
