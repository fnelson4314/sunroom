// Runnable checks for the offline queue. Mirrors the rules in
// services/offlineQueue.ts — if you change one there, change it here.
//   node tests/offline_queue.test.mjs
import assert from "node:assert";

const sameDesign = (a, b) =>
  a.localId === b.localId || (!!a.draftId && a.draftId === b.draftId);
const isGeneration = (e) => e.kind === "generation";
const supersede = (items, entry) => items.filter((i) => !sameDesign(i, entry));

// ── Rule 1: one entry per design, last write wins ────────────────────────────
// A draft is a whole snapshot, not a diff, so five queued versions of the same
// design would sync as the newest one four times over.
const queueDraft = (items, entry) => {
  const parked = items.find((i) => isGeneration(i) && sameDesign(i, entry));
  if (parked) {
    // Merge into the parked generation instead of replacing it — see Rule 2.
    return items.map((i) =>
      i === parked
        ? { ...i, draftState: entry.draftState, sessionName: entry.sessionName }
        : i,
    );
  }
  return [...supersede(items, entry), { ...entry, kind: "draft" }];
};
const queueGeneration = (items, entry) => [
  ...supersede(items, entry),
  { ...entry, kind: "generation" },
];

let q = [];
q = queueDraft(q, { localId: "L1", draftId: null, sessionName: "first" });
q = queueDraft(q, { localId: "L1", draftId: null, sessionName: "second" });
assert.strictEqual(q.length, 1, "same localId replaces, never appends");
assert.strictEqual(q[0].sessionName, "second", "last write wins");

// The same design arriving under its SERVER id must replace the local copy, or
// it syncs twice and the rep gets a duplicate session.
q = queueDraft(q, { localId: "L1", draftId: "S1", sessionName: "third" });
assert.strictEqual(q.length, 1);
q = queueDraft(q, { localId: "L2", draftId: "S1", sessionName: "same row" });
assert.strictEqual(q.length, 1, "matching draftId replaces a different localId");

// Genuinely different designs coexist.
q = queueDraft(q, { localId: "L3", draftId: "S2", sessionName: "other design" });
assert.strictEqual(q.length, 2);

// ── Rule 2: a parked RENDER is never downgraded to a draft ───────────────────
// The rep pressed Generate with no signal and is told the design will render
// itself later. An auto-save afterwards (they hop back to Configure and jump
// away) must not quietly delete that promise.
let g = [];
g = queueGeneration(g, {
  localId: "L9",
  draftId: null,
  sessionName: "appointment",
  draftState: { walls: 1 },
  generation: { wall_data: "ORIGINAL" },
});
g = queueDraft(g, {
  localId: "L9",
  draftId: null,
  sessionName: "appointment",
  draftState: { walls: 2 },
});
assert.strictEqual(g.length, 1, "the draft merges in, it does not append");
assert.strictEqual(g[0].kind, "generation", "still a render, not a draft");
assert.deepStrictEqual(g[0].draftState, { walls: 2 }, "newer config kept");
// The render payload was captured when Generate was pressed and does NOT
// follow a later edit — the same thing that happens online, where an auto-save
// rewrites draft_state while a render from the older config is in flight.
assert.strictEqual(g[0].generation.wall_data, "ORIGINAL");

// Pressing Generate again DOES replace it, payload and all.
g = queueGeneration(g, {
  localId: "L9",
  draftId: null,
  sessionName: "appointment",
  draftState: { walls: 2 },
  generation: { wall_data: "REDONE" },
});
assert.strictEqual(g.length, 1);
assert.strictEqual(g[0].generation.wall_data, "REDONE");

// ── Rule 3: which failures are permanent ─────────────────────────────────────
// 4xx means the server refuses this payload — retrying forever would wedge the
// queue. But 401/403/408/429 mean "not now": an expired token must never eat a
// rep's unsynced configuration.
const drops = (status) =>
  !!status &&
  status >= 400 &&
  status < 500 &&
  ![401, 403, 408, 429].includes(status);

assert.strictEqual(drops(400), true, "bad payload is permanent");
assert.strictEqual(drops(404), true, "the row is gone");
assert.strictEqual(drops(422), true);
assert.strictEqual(drops(401), false, "expired token — retry, never drop");
assert.strictEqual(drops(403), false);
assert.strictEqual(drops(429), false, "rate limited — retry");
assert.strictEqual(drops(500), false, "server fault — retry");
assert.strictEqual(drops(undefined), false, "no response at all = offline");

// ── Rule 4: what counts as "no signal" ───────────────────────────────────────
// Getting this wrong in either direction is bad: treat a real rejection as
// offline and the rep is promised a render that will never happen; treat a dead
// network as a failure and the appointment dies on a red error screen.
const isNetworkError = (e, onLine = true) => {
  if (!onLine) return true;
  if (!e) return false;
  if (e.response) return e.response.status >= 500;
  return (
    e.code === "ERR_NETWORK" ||
    e.code === "ECONNABORTED" ||
    /network|timeout|failed to fetch/i.test(String(e.message ?? ""))
  );
};

assert.strictEqual(isNetworkError({ code: "ERR_NETWORK" }), true);
assert.strictEqual(isNetworkError({ message: "Network Error" }), true);
assert.strictEqual(isNetworkError({ message: "timeout of 0ms exceeded" }), true);
assert.strictEqual(isNetworkError({ response: { status: 502 } }), true);
assert.strictEqual(
  isNetworkError({ response: { status: 400 } }),
  false,
  "a server that says no is not a dead network",
);
assert.strictEqual(isNetworkError({ response: { status: 401 } }), false);
assert.strictEqual(
  isNetworkError({ response: { status: 400 } }, false),
  true,
  "the browser saying it is offline wins over any status",
);

console.log(
  "offline queue: one entry per design, a parked render survives an edit, " +
    "and 401 never eats a draft",
);
