"""Runnable check for identity + per-salesperson isolation. No network, no DB.

    python test_auth.py

A local EC P-256 key pair stands in for the project's signing key, so the whole
auth-ON path runs without a live Supabase project, without reaching the JWKS
endpoint, and without a credit spent. That matters more here than anywhere else
in this repo: the toggle's whole design (app/config.py) is that dev and
production share ONE code path, and this is what proves the production half
works before the day it has to.

The project signs with ECC P-256 → ES256, asymmetric. There is no shared secret
in our config: verification uses the PUBLIC keys the project publishes at
/auth/v1/.well-known/jwks.json. The "Legacy HS256 (Shared Secret)" still shown in
the dashboard is the pre-rotation key, kept only until tokens signed by it
expire — it is not what new sign-ins use.

What this pins, and what each one costs if it breaks:
  - the toggle FAILS CLOSED — no key source means refuse to boot, and an
    unreachable one means reject the request, never wave it through;
  - the algorithm list is fixed, which is what refuses `alg=none` and the
    "sign HS256 using the public key as the shared secret" confusion attack;
  - the dev identity is NOT an admin, so owns() genuinely compares ids in dev
    instead of short-circuiting and rotting until the switch is flipped;
  - a role is read from app_metadata and NOWHERE else — user_metadata is
    writable by the signed-in user, so a role stored there is self-granted;
  - "not yours" and "not there" are indistinguishable from the outside.
"""

import importlib
import os
import sys
import types
from datetime import datetime, timedelta, timezone

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import HTTPException

# app/ lives one level up now that this file is in tests/ (or tools/).
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

PROJECT_URL = "https://example-project.supabase.co"

# Stands in for the project's ECC P-256 signing key.
KEY = ec.generate_private_key(ec.SECP256R1())
PUBLIC = KEY.public_key()
OTHER_KEY = ec.generate_private_key(ec.SECP256R1())
PUBLIC_PEM = PUBLIC.public_bytes(
    encoding=serialization.Encoding.PEM,
    format=serialization.PublicFormat.SubjectPublicKeyInfo,
)


DEV_ID = "test-dev-identity"


def reload_auth(enabled: bool, url: str = PROJECT_URL, dev_id: str = DEV_ID):
    """Re-import config+auth under a given env. Returns (config, auth) or raises.

    Every value this check depends on is set HERE rather than inherited from the
    developer's .env. It did inherit DEV_SALESPERSON_ID once, and broke the day
    that was legitimately pointed at a real auth uuid — a check that fails when
    the config changes correctly is telling you about your own test.
    """
    os.environ["AUTH_ENABLED"] = "true" if enabled else "false"
    # Set rather than popped: load_dotenv() would refill a missing key from the
    # real .env, and "" is still present so it leaves this alone.
    os.environ["SUPABASE_URL"] = url or ""
    os.environ["DEV_SALESPERSON_ID"] = dev_id
    for mod in ("app.auth", "app.config"):
        sys.modules.pop(mod, None)
    config = importlib.import_module("app.config")
    auth = importlib.import_module("app.auth")
    # The key lookup is the ONE thing that would touch the network. Swapped for
    # the local public key so every other check below is exercised for real.
    # The original is kept so the JWKS-outage section at the bottom can put it
    # back and exercise the real resolution path.
    auth._real_signing_key = auth._signing_key
    auth._signing_key = lambda _token: PUBLIC
    return config, auth


def token(sub="user-a", key=KEY, role=None, ttl_seconds=3600,
          aud="authenticated", email="a@example.com", algorithm="ES256"):
    now = datetime.now(timezone.utc)
    claims = {
        "sub": sub, "aud": aud, "email": email,
        "iat": now, "exp": now + timedelta(seconds=ttl_seconds),
    }
    if role is not None:
        claims["app_metadata"] = {"role": role}
    return jwt.encode(claims, key, algorithm=algorithm)


class Creds:
    """Stand-in for FastAPI's HTTPAuthorizationCredentials."""

    def __init__(self, credentials):
        self.credentials = credentials


def status_of(fn, *a, **kw):
    try:
        fn(*a, **kw)
    except HTTPException as e:
        return e.status_code
    return 200


# ── The toggle fails closed ──────────────────────────────────────────────────
# With no SUPABASE_URL there is no JWKS endpoint, so no token can be verified.
# Both tempting behaviours — fall back to the dev identity, or trust unverified
# claims — mean "auth is quietly off on a deployed host".
try:
    reload_auth(True, url="")
    raise AssertionError("AUTH_ENABLED=true with no SUPABASE_URL must not start")
except RuntimeError as e:
    assert "SUPABASE_URL" in str(e), e

# Opt-in only: anything that isn't an affirmative value leaves auth OFF, so a
# typo can never silently disable it... and never silently enable it either.
os.environ["SUPABASE_URL"] = PROJECT_URL
for raw, expected in (
    ("true", True), ("TRUE", True), ("1", True), ("yes", True), ("on", True),
    ("false", False), ("no", False), ("", False), ("maybe", False),
):
    os.environ["AUTH_ENABLED"] = raw
    sys.modules.pop("app.config", None)
    assert importlib.import_module("app.config").AUTH_ENABLED is expected, raw

# The JWKS url is derived, never configured — one less thing to get wrong.
sys.modules.pop("app.config", None)
cfg = importlib.import_module("app.config")
assert cfg.SUPABASE_JWKS_URL == f"{PROJECT_URL}/auth/v1/.well-known/jwks.json"
assert not hasattr(cfg, "SUPABASE_JWT_SECRET"), (
    "the shared secret is gone — this project signs asymmetrically, and a "
    "leftover secret would be a second, unused verification path to confuse"
)


# ── Auth OFF: the dev identity ───────────────────────────────────────────────
config, auth = reload_auth(False)
dev = auth.require_identity(key="k", creds=None)
# Whatever DEV_SALESPERSON_ID says — it is expected to be repointed at a real
# auth uuid once the backfill runs, so that dev mode keeps seeing the same rows
# auth mode does. The invariant is that the identity FOLLOWS the config.
assert dev.salesperson_id == config.DEV_SALESPERSON_ID == DEV_ID
assert dev.is_dev is True
# NOT an admin. An admin dev identity makes owns() return True unconditionally,
# so the ownership check would never actually run until the day auth went on —
# the exact rot the single-path design exists to prevent.
assert dev.is_admin is False, "the dev identity must not be an admin"
assert auth.owns({"salesperson_id": DEV_ID}, dev) is True
assert auth.owns({"salesperson_id": "somebody-else"}, dev) is False
assert auth.owns({"salesperson_id": None}, dev) is False
# A token is IGNORED with auth off — no half-on state where some requests are
# authenticated and some are not.
assert auth.require_identity(key="k", creds=Creds(token(sub="real"))).is_dev is True


# ── Auth ON: verification against the published public key ───────────────────
config, auth = reload_auth(True)

me = auth.require_identity(key="k", creds=Creds(token(sub="user-a")))
assert me.salesperson_id == "user-a"
assert me.email == "a@example.com"
assert me.is_admin is False
assert me.is_dev is False, "a verified caller must never look like the dev one"

# Every credential failure is a 401, and none of them leaks which check tripped.
assert status_of(auth.require_identity, key="k", creds=None) == 401, "missing token"
assert status_of(auth.require_identity, key="k", creds=Creds("")) == 401, "empty token"
assert status_of(auth.require_identity, key="k", creds=Creds("not.a.token")) == 401
assert status_of(
    auth.require_identity, key="k", creds=Creds(token(ttl_seconds=-60))
) == 401, "expired token"
assert status_of(
    auth.require_identity, key="k", creds=Creds(token(key=OTHER_KEY))
) == 401, "a token signed by a different key must not verify"
assert status_of(
    auth.require_identity, key="k", creds=Creds(token(aud="anon"))
) == 401, "wrong audience"

# ── The two algorithm-confusion bypasses ─────────────────────────────────────
# Both are refused by naming the algorithms explicitly instead of trusting the
# token header's own `alg`.
unsigned = jwt.encode(
    {"sub": "attacker", "aud": "authenticated"}, None, algorithm="none"
)
assert status_of(auth.require_identity, key="k", creds=Creds(unsigned)) == 401, (
    "alg=none must be refused"
)
# The classic asymmetric→symmetric confusion: the verifying key is PUBLIC, so an
# attacker signs HS256 using that public key as the shared secret. If the server
# honoured the header's own alg it would verify, and anyone could mint any
# identity they liked.
#
# Assembled by hand because PyJWT's encode() refuses to HMAC with an asymmetric
# key — a guard on OUR side of the fence that an attacker simply would not have.
# Testing through that guard would have proved nothing about the server.
def _forge_hs256(claims: dict, secret: bytes) -> str:
    import base64, hashlib, hmac, json

    def b64(raw: bytes) -> bytes:
        return base64.urlsafe_b64encode(raw).rstrip(b"=")

    header = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    payload = b64(json.dumps(claims).encode())
    signing_input = header + b"." + payload
    sig = b64(hmac.new(secret, signing_input, hashlib.sha256).digest())
    return (signing_input + b"." + sig).decode()


confused = _forge_hs256(
    {
        "sub": "attacker",
        "aud": "authenticated",
        "exp": int((datetime.now(timezone.utc) + timedelta(hours=1)).timestamp()),
    },
    PUBLIC_PEM,
)
assert status_of(auth.require_identity, key="k", creds=Creds(confused)) == 401, (
    "HS256 signed with the public key must be refused"
)

# A verified token with no subject identifies nobody.
assert status_of(
    auth.identity_from_claims, {"aud": "authenticated", "email": "x@y.z"}
) == 401, "no sub"

# The API key still gates, independently of the token.
assert status_of(auth.require_api_key, key="wrong-key") == 401
assert status_of(auth.require_api_key, key=None) == 401


# ── An unreachable JWKS endpoint rejects; it never waves anyone through ──────
def _boom(_token):
    raise jwt.PyJWKClientError("could not fetch jwks")


saved_lookup = auth._signing_key
auth._signing_key = _boom
code = status_of(auth.require_identity, key="k", creds=Creds(token()))
assert code == 503, f"a key lookup that cannot run must reject, got {code}"
auth._signing_key = saved_lookup
# Sanity: the same token verifies again once the lookup works, so the 503 above
# really was the lookup and not a bad token.
assert auth.require_identity(key="k", creds=Creds(token())).salesperson_id == "user-a"


# ── The role comes from app_metadata and nowhere else ────────────────────────
admin = auth.require_identity(key="k", creds=Creds(token(sub="boss", role="admin")))
assert admin.is_admin is True
assert auth.require_admin(admin) is admin
assert status_of(auth.require_admin, me) == 403, "non-admins must be refused"

# user_metadata is writable by the signed-in user through the normal Supabase
# client. A role honoured from there is a role anyone can grant themselves.
now = datetime.now(timezone.utc)
self_granted = jwt.encode(
    {"sub": "sneaky", "aud": "authenticated", "iat": now,
     "exp": now + timedelta(hours=1),
     "user_metadata": {"role": "admin"}, "app_metadata": {}},
    KEY, algorithm="ES256",
)
assert auth.require_identity(key="k", creds=Creds(self_granted)).is_admin is False, (
    "a role in user_metadata must never be honoured"
)
# Neither does a role sitting at the top level of the claims.
top_level = jwt.encode(
    {"sub": "s", "aud": "authenticated", "iat": now,
     "exp": now + timedelta(hours=1), "role": "admin"},
    KEY, algorithm="ES256",
)
assert auth.require_identity(key="k", creds=Creds(top_level)).is_admin is False


# ── display_name: the same metadata, and the OPPOSITE decision ────────────
# The rep's NAME does come from user_metadata, and that is deliberate rather
# than inconsistent: it is stamped onto a session at create so the contract can
# say who did the job, and the worst a rep can do by writing it is misspell
# their own name on their own contract. The role above is an access decision
# and can never come from the same place. Both rules live in one function, so
# both are pinned here.
named = jwt.encode(
    {"sub": "rep-1", "aud": "authenticated", "iat": now,
     "exp": now + timedelta(hours=1), "email": "knelson@example.com",
     "user_metadata": {"display_name": "Kevin Nelson", "role": "admin"}},
    KEY, algorithm="ES256",
)
who = auth.require_identity(key="k", creds=Creds(named))
assert who.display_name == "Kevin Nelson"
assert who.is_admin is False, "a name from user_metadata must not carry a role with it"

# Supabase writes whichever key the dashboard or the client used, so all three
# are read, in order. A rep whose name is under full_name is not nameless.
for key, want in (("full_name", "Foster Nelson"), ("name", "Foster Nelson")):
    tok = jwt.encode(
        {"sub": "rep-2", "aud": "authenticated", "iat": now,
         "exp": now + timedelta(hours=1), "user_metadata": {key: want}},
        KEY, algorithm="ES256",
    )
    assert auth.require_identity(key="k", creds=Creds(tok)).display_name == want

# NEVER the email. A gmail address printed on a contract's Champion Rep line is
# worse than a blank the rep fills in by hand, so no name means None.
for meta in ({}, {"display_name": "   "}, {"display_name": 42}):
    tok = jwt.encode(
        {"sub": "rep-3", "aud": "authenticated", "iat": now,
         "exp": now + timedelta(hours=1), "email": "rep@gmail.com",
         "user_metadata": meta},
        KEY, algorithm="ES256",
    )
    got = auth.require_identity(key="k", creds=Creds(tok))
    assert got.display_name is None, f"{meta} should have no name, got {got.display_name}"
    assert got.email == "rep@gmail.com", "the email is still carried, just never as a name"


# ── Ownership ────────────────────────────────────────────────────────────────
a = auth.Identity(salesperson_id="user-a")
b = auth.Identity(salesperson_id="user-b")
boss = auth.Identity(salesperson_id="boss", is_admin=True)

assert auth.owns({"salesperson_id": "user-a"}, a) is True
assert auth.owns({"salesperson_id": "user-a"}, b) is False
assert auth.owns({"salesperson_id": "user-b"}, a) is False
# Admin reaches everything, including rows still on the pre-auth dev id — which
# is how a missed backfill surfaces as visible-to-admin rather than as lost data.
assert auth.owns({"salesperson_id": "user-a"}, boss) is True
assert auth.owns({"salesperson_id": "dev-salesperson-1"}, boss) is True  # pre-auth leftovers
assert auth.owns({"salesperson_id": None}, boss) is True
# An unowned row is nobody's but the admin's. Returning True for a NULL owner
# would hand every pre-auth row to whoever asked first.
assert auth.owns({"salesperson_id": None}, a) is False
assert auth.owns({}, a) is False
assert auth.owns({"salesperson_id": ""}, a) is False


# ── load_owned_session, against a fake table ─────────────────────────────────
# Injected as a module so the function's local `from app.database import
# supabase` resolves to this and never builds a real client — the check stays
# runnable on a fresh clone with no .env.
class _Result:
    def __init__(self, data):
        self.data = data


class _Query:
    def __init__(self, rows, columns, seen):
        self.rows, self.columns, self.seen, self._id = rows, columns, seen, None

    def eq(self, column, value):
        self._id = value
        return self

    def execute(self):
        self.seen.append(self.columns)
        return _Result([r for r in self.rows if r.get("id") == self._id])


class FakeSupabase:
    def __init__(self, rows):
        self.rows, self.selects = rows, []

    def table(self, _name):
        return self

    def select(self, columns):
        return _Query(self.rows, columns, self.selects)


fake = FakeSupabase([
    {"id": "s-a", "salesperson_id": "user-a", "draft_state": {"x": 1}},
    {"id": "s-b", "salesperson_id": "user-b"},
    {"id": "s-legacy", "salesperson_id": "dev-salesperson-1"},
    {"id": "s-orphan", "salesperson_id": None},
])
fake_db = types.ModuleType("app.database")
fake_db.supabase = fake
sys.modules["app.database"] = fake_db

# Your own row comes back whole.
assert auth.load_owned_session("s-a", a)["draft_state"] == {"x": 1}

# Someone else's row and a row that does not exist are INDISTINGUISHABLE. A 403
# on the first would confirm it exists, turning every session route into an
# oracle for enumerating other people's session ids.
assert status_of(auth.load_owned_session, "s-b", a) == 404, "another user's row"
assert status_of(auth.load_owned_session, "s-nope", a) == 404, "no such row"
assert status_of(auth.load_owned_session, "s-orphan", a) == 404, "unowned row"

# Admin reaches all of them, including the pre-auth leftovers.
for sid in ("s-a", "s-b", "s-legacy", "s-orphan"):
    assert auth.load_owned_session(sid, boss)["id"] == sid

# salesperson_id is always fetched, even when the caller asked for other columns
# — otherwise the check would run against a row that never carried it and every
# request would 404.
fake.selects.clear()
auth.load_owned_session("s-a", a, "id, status")
assert "salesperson_id" in fake.selects[0], fake.selects
# ...and not duplicated when it was already asked for.
fake.selects.clear()
auth.load_owned_session("s-a", a, "id, salesperson_id")
assert fake.selects[0].count("salesperson_id") == 1, fake.selects
fake.selects.clear()
auth.load_owned_session("s-a", a)
assert fake.selects[0] == "*"

# ── The JWKS endpoint going away must not sign everyone out ──────────────────
# A flaky connection once 503'd every authenticated request for as long as the
# network was bad: the key fetch has a 30s default timeout and re-ran on every
# request, so the whole app looked hung. Public keys are public and rotate on
# the order of years, so the last known good one keeps working while the
# endpoint is unreachable. A token signed by an UNKNOWN key still fails closed.

class _Boom:
    """A PyJWKClient whose endpoint is down."""

    def __init__(self):
        self.calls = 0

    def get_signing_key_from_jwt(self, _token):
        self.calls += 1
        raise jwt.PyJWKClientConnectionError('Fail to fetch data from the url')


kid_a = "key-a"
good = jwt.PyJWK.from_dict({
    **jwt.algorithms.ECAlgorithm.to_jwk(KEY.public_key(), as_dict=True),
    "kid": kid_a, "use": "sig", "alg": "ES256",
})

# Prime the cache the way a successful fetch (or warm_jwks) would.
auth._key_cache.clear()
auth._key_cache[kid_a] = good.key

boom = _Boom()
auth._jwk_client = boom
# Put the REAL resolver back; _load() above swapped it for a fixed key.
auth._signing_key = auth._real_signing_key

# A token whose kid we have cached still verifies while the endpoint is down.
tok = jwt.encode(
    {"sub": "user-a", "aud": "authenticated",
     "iat": datetime.now(timezone.utc),
     "exp": datetime.now(timezone.utc) + timedelta(seconds=3600)},
    KEY, algorithm="ES256", headers={"kid": kid_a},
)
assert auth._claims(tok)["sub"] == "user-a", "cached key should still verify"
assert boom.calls == 1, "it must try the live endpoint first"

# A token naming a kid we have NEVER seen fails closed, with 503 (our outage)
# rather than 401 (their credentials) so a valid session is not sent to login.
unknown = jwt.encode(
    {"sub": "user-a", "aud": "authenticated",
     "iat": datetime.now(timezone.utc),
     "exp": datetime.now(timezone.utc) + timedelta(seconds=3600)},
    KEY, algorithm="ES256", headers={"kid": "never-seen"},
)
assert status_of(auth._claims, unknown) == 503, "unknown kid must fail closed"

# An EXPIRED token is still rejected even when its key is cached: the fallback
# relaxes where the key comes from, never whether the claims are checked.
stale = jwt.encode(
    {"sub": "user-a", "aud": "authenticated",
     "iat": datetime.now(timezone.utc) - timedelta(seconds=7200),
     "exp": datetime.now(timezone.utc) - timedelta(seconds=3600)},
    KEY, algorithm="ES256", headers={"kid": kid_a},
)
assert status_of(auth._claims, stale) == 401, "expired token must still be 401"

# A token signed by a DIFFERENT key but naming a cached kid must not verify.
forged = jwt.encode(
    {"sub": "user-a", "aud": "authenticated",
     "iat": datetime.now(timezone.utc),
     "exp": datetime.now(timezone.utc) + timedelta(seconds=3600)},
    OTHER_KEY, algorithm="ES256", headers={"kid": kid_a},
)
assert status_of(auth._claims, forged) == 401, "wrong signature must be 401"

# warm_jwks never raises, whatever the network is doing.
auth.warm_jwks()

auth._jwk_client = None
auth._key_cache.clear()
auth._signing_key = lambda _token: PUBLIC

print("auth: ES256 against published keys, fails closed, alg-confusion refused, "
      "roles only from app_metadata and names only from user_metadata, "
      "not-yours is indistinguishable from not-there, "
      "a dead JWKS endpoint does not sign anyone out")
