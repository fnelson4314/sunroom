// A 401 used to refresh the token and then reject anyway, telling the rep to
// "try again" — so the refresh only ever helped the NEXT request they happened
// to make. Every caller that catches its own failure quietly (camera's re-plot
// load) showed an empty state and came good only after navigating away and
// back: "the photo and points didn't show up, then they did the second time".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const source = readFileSync(new URL("./services/api.ts", APP_ROOT), "utf8");
const fn = source.match(/export const onResponseError = async \(error: any\) => \{[\s\S]*?\n\};/)[0];

function build({ refreshOk }) {
  const calls = { refreshes: 0, replays: [] };
  const api = async (cfg) => {
    calls.replays.push(cfg);
    return { data: "ok", config: cfg };
  };
  const refreshSession = async () => {
    calls.refreshes++;
    return refreshOk;
  };
  const exports = {};
  new Function(
    "exports", "api", "refreshSession",
    ts.transpileModule(fn, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  )(exports, api, refreshSession);
  return { onResponseError: exports.onResponseError, calls };
}

const err = (status, headers = {}) => ({
  response: { status },
  config: { url: "/sessions/x", headers },
  message: "Request failed",
});

// A 401 on a request that carried a token: refresh, then REPLAY it. The caller
// gets the real response and never sees the failure.
{
  const { onResponseError, calls } = build({ refreshOk: true });
  const e = err(401, { Authorization: "Bearer stale" });
  const out = await onResponseError(e);
  assert.equal(out.data, "ok");
  assert.equal(calls.refreshes, 1);
  assert.equal(calls.replays.length, 1);
  // The replay is marked, so one bad token costs one extra round trip.
  assert.equal(calls.replays[0].__retried401, true);
}

// The replay itself 401ing must NOT loop — no second refresh, no second replay.
{
  const { onResponseError, calls } = build({ refreshOk: true });
  const e = err(401, { Authorization: "Bearer stale" });
  e.config.__retried401 = true;
  await assert.rejects(() => onResponseError(e));
  assert.equal(calls.refreshes, 0);
  assert.equal(calls.replays.length, 0);
  assert.match(e.message, /sign in again/);
}

// A refresh that fails is a real expiry: reject, and say the one thing the rep
// can act on. No replay against a token still known to be dead.
{
  const { onResponseError, calls } = build({ refreshOk: false });
  const e = err(401, { Authorization: "Bearer dead" });
  await assert.rejects(() => onResponseError(e));
  assert.equal(calls.replays.length, 0);
  assert.match(e.message, /sign in again/);
}

// No token at all is the login screen. Refreshing a session that does not exist
// just adds a failed round trip to every sign-in attempt.
{
  const { onResponseError, calls } = build({ refreshOk: true });
  await assert.rejects(() => onResponseError(err(401)));
  assert.equal(calls.refreshes, 0);
  assert.equal(calls.replays.length, 0);
}

// 503 is the SERVER failing to verify, not bad credentials — it must keep its
// own message and never be retried into a loop against a struggling backend.
{
  const { onResponseError, calls } = build({ refreshOk: true });
  const e = err(503, { Authorization: "Bearer fine" });
  e.response.data = { detail: "Auth keys unreachable" };
  await assert.rejects(() => onResponseError(e));
  assert.equal(calls.refreshes, 0);
  assert.equal(calls.replays.length, 0);
  assert.equal(e.message, "Auth keys unreachable");
}

// Everything else passes through untouched.
{
  const { onResponseError } = build({ refreshOk: true });
  const e = err(500, { Authorization: "Bearer fine" });
  await assert.rejects(() => onResponseError(e));
  assert.equal(e.message, "Request failed");
}

console.log("auth retry: all checks passed");
