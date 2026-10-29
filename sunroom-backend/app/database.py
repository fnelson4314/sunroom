import httpx
from supabase import create_client, Client
from app.config import SUPABASE_URL, SUPABASE_SERVICE_KEY

supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE_KEY)

# THE DATABASE CLIENT SPEAKS HTTP/1.1 (2026-10-28). postgrest-py builds its own
# httpx client with http2=True, and one long-lived HTTP/2 connection gets
# closed by Supabase's edge while idle (GOAWAY). The next request on it fails
# with `httpx.RemoteProtocolError: Server disconnected` and the route 500s:
# 52 in 30h, mostly the live heartbeat and once a rep's draft save. Its own
# retry only covers 503/520 RESPONSES, never a dropped connection. On HTTP/1.1
# httpcore checks a pooled connection is still open before reusing it, so a
# server-closed one is dropped instead of failing the request.
_pg = supabase.postgrest.session
supabase.postgrest.session = httpx.Client(
    base_url=_pg.base_url,
    headers=_pg.headers,
    timeout=_pg.timeout,
    follow_redirects=True,
    http2=False,
)
_pg.close()
