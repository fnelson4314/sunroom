// Runnable check for RE-ENTERING a saved design. Mirrors enterSavedSession()
// in contexts/DesignSession.tsx and the `disabled` predicate in
// components/FlowNav.tsx — change a rule there, change it here.
//   node tests/session_revisit.test.mjs
//
// The bug this pins: the flow context was only ever filled by the FORWARD flow,
// so opening a saved session left draftId and lastRender null. Design and Quote
// stayed locked in the jump menu, the Configure jump carried draftId "" (blank
// configurator, plus a stray new draft row), and the Photo jump hit camera's
// "no draftId = brand new capture" branch and reset the whole session.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const FLOW_STEPS = [
  { route: "/camera" },
  { route: "/configure" },
  { route: "/generate", nonNavigable: true },
  { route: "/editor" },
  { route: "/quote" },
];

// contexts/DesignSession.tsx
const enterSavedSession = (ctx, row) => {
  if (row.id === ctx.draftId) return ctx; // already the active design
  const urls = (
    row.render_urls?.length
      ? row.render_urls
      : row.render_url
        ? [row.render_url]
        : []
  ).filter(Boolean);
  return {
    draftId: row.id,
    photoUri: row.house_photo_url ?? "",
    lastRender: urls.length
      ? { key: "", sessionId: row.id, renderUrls: urls }
      : null,
    furthestStep: urls.length ? FLOW_STEPS.length - 1 : 1,
  };
};

// components/FlowNav.tsx
const navigable = (ctx, current) =>
  FLOW_STEPS.map((step, idx) => {
    const needsRender = step.route === "/editor" || step.route === "/quote";
    const disabled =
      idx === current ||
      idx > ctx.furthestStep ||
      (needsRender && !ctx.lastRender) ||
      !!step.nonNavigable;
    return disabled ? null : step.route;
  }).filter(Boolean);

const EMPTY = { draftId: null, photoUri: "", lastRender: null, furthestStep: 0 };

// ── A completed session: every step reachable, and every jump carries the row ──
const done = enterSavedSession(EMPTY, {
  id: "sess-A",
  render_url: "https://x/a.png",
  house_photo_url: "https://x/photo.jpg",
});
assert.equal(done.draftId, "sess-A", "the jump target must know which row to load");
assert.equal(done.photoUri, "https://x/photo.jpg");
assert.deepEqual(done.lastRender, {
  key: "",
  sessionId: "sess-A",
  renderUrls: ["https://x/a.png"],
});
// key "" so Generate never mistakes a reopened render for a cache hit.
assert.equal(done.lastRender.key, "");
// Standing on Quote, everything else except the transient Generate is open.
assert.deepEqual(navigable(done, 4), ["/camera", "/configure", "/editor"]);
// Standing on Configure — the reported failure was Design/Quote greyed out here.
assert.deepEqual(navigable(done, 1), ["/camera", "/editor", "/quote"]);

// ── render_urls wins over render_url, and blanks are dropped ──
const multi = enterSavedSession(EMPTY, {
  id: "sess-M",
  render_url: "https://x/old.png",
  render_urls: ["https://x/1.png", "", "https://x/2.png"],
});
assert.deepEqual(multi.lastRender.renderUrls, ["https://x/1.png", "https://x/2.png"]);

// ── A saved draft with no render: Design/Quote stay locked, Configure opens ──
const draft = enterSavedSession(EMPTY, { id: "sess-B" });
assert.equal(draft.draftId, "sess-B");
assert.equal(draft.lastRender, null);
assert.deepEqual(navigable(draft, 1), ["/camera"]);

// ── Switching designs ASSIGNS progress, never merges it ──
// Opening a render-less draft right after a completed session must not leave
// the previous design's render behind the Design step.
const switched = enterSavedSession(done, { id: "sess-B" });
assert.equal(switched.lastRender, null, "stale render carried into another design");
assert.equal(switched.photoUri, "", "stale photo carried into another design");
assert.equal(switched.furthestStep, 1);
assert.deepEqual(navigable(switched, 1), ["/camera"]);

// ── Re-seeding the design we are ALREADY on is a no-op ──
// Mid-flow (editor → quote) this fires with the current session; overwriting
// would replace a lastRender holding a real renderKey with one keyed "", and
// Generate would stop reusing the render it already paid for.
const midFlow = {
  draftId: "sess-A",
  photoUri: "file:///local.jpg",
  lastRender: { key: "real|key", sessionId: "sess-A", renderUrls: ["u"] },
  furthestStep: 4,
};
assert.deepEqual(
  enterSavedSession(midFlow, { id: "sess-A", render_url: "https://x/a.png" }),
  midFlow,
);

// ── Arriving on the editor FORWARD, straight off a generation ────────────────
// app/editor.tsx. Two bugs, one trip: it marked step 2 (Generate) reached
// instead of 3 (Design), so Tweak was a one-way trip off the render; and it
// carried draftId "" whenever generate.tsx had INSERTED the row (the normal
// path now), so Save draft in the configurator minted a SECOND row beside the
// completed session.
const onEditor = (params, ctx) => ({
  ...ctx,
  draftId: params.draftId || params.sessionId || ctx.draftId,
  lastRender:
    ctx.lastRender ??
    { key: "", sessionId: params.sessionId, renderUrls: params.urls },
  furthestStep: Math.max(ctx.furthestStep, FLOW_STEPS.indexOf(FLOW_STEPS.find((s) => s.route === "/editor"))),
});

const inserted = onEditor(
  { sessionId: "sess-N", draftId: "", urls: ["https://x/n.png"] },
  EMPTY,
);
assert.equal(inserted.draftId, "sess-N", "Tweak must open the row the render is on");
// Standing on Configure after Tweak, the render is still reachable. Quote is
// not: this design has only reached Design, and reachStep never runs backward.
assert.deepEqual(navigable(inserted, 1), ["/camera", "/editor"]);

console.log("session revisit: all checks passed");

// ── Brand-new capture vs. returning to one ───────────────────────────────────
// app/camera.tsx. The destructive branch (resetSession, which wipes the photo
// and every plotted point) needs POSITIVE evidence of a new capture, and the
// two directions have each caused a real bug:
//
//   Too eager: it fired on a falsy `params.draftId`, and FlowNav sends
//   draftId "" on a design's first jump (its row id did not exist when FlowNav
//   read the context) — so Configure -> Photo destroyed the capture.
//
//   Too shy: after a draft save the session still holds that design's row id,
//   photo and points, so "New design" from Home restored the PREVIOUS house
//   photo and its points under a new session. Home resets explicitly instead.
const isNewCapture = (ctx, params) => !(params.draftId || ctx.draftId) && !ctx.photoUri;

const inFlight = { draftId: null, photoUri: "data:image/jpeg;base64,AAAA" };
const saved = { draftId: "row-1", photoUri: "https://x/house.jpg" };
const blank = { draftId: null, photoUri: "" };

// FlowNav's first jump back: no row id yet, but a capture is in flight.
assert.strictEqual(
  isNewCapture(inFlight, { draftId: "" }), false,
  "must not reset a capture that has no row yet",
);
// Returning to a saved design, by param or by context.
assert.strictEqual(isNewCapture(blank, { draftId: "row-1" }), false);
assert.strictEqual(isNewCapture(saved, {}), false);
// Home -> New design: it calls resetSession first, so the context is blank.
assert.strictEqual(isNewCapture(blank, {}), true, "a cleared session is a new capture");
// The bug the user hit: without Home clearing, a saved draft still in context
// makes a new design look like a re-entry and the old photo comes back.
assert.strictEqual(
  isNewCapture(saved, {}), false,
  "Home must clear the session itself — camera cannot tell these apart",
);

console.log("camera entry: a capture in flight is never reset; New design clears it at the source");

// ── A draft ROW is only ever created on purpose ──────────────────────────────
// app/configure.tsx autoSaveDraft. It has two jobs and they are not the same:
// KEEP the work (always, in the shared session) and WRITE A ROW (only when
// asked). Wiring the flow menu to the second put an "Untitled Configuration" in
// the rep's session list every time they stepped back to the photo.
const autoSave = ({ draftId, create = false }) => {
  const kept = true; // setDraftState always runs
  if (!draftId && !create) return { kept, wrote: null };
  return { kept, wrote: draftId ?? "new-row" };
};

// BOTH free looks are stateless — they must leave the sessions list alone.
// handleGenerate passes `create: dest === "generate"`, so only that branch
// creates.
const handleGenerate = ({ draftId, dest }) =>
  autoSave({ draftId, create: dest === "generate" });
for (const dest of ["preview", "scene"])
  assert.strictEqual(handleGenerate({ draftId: null, dest }).wrote, null,
    `${dest} is free and must not create a row`);
assert.strictEqual(handleGenerate({ draftId: null, dest: "generate" }).wrote, "new-row",
  "generating creates the session row");
// A design that already has a row still gets updated either way.
assert.strictEqual(handleGenerate({ draftId: "row-1", dest: "preview" }).wrote, "row-1");
// The work is published to the shared session on EVERY path, which is what lets
// the preview's own Generate button create a row carrying the full config.
assert.strictEqual(handleGenerate({ draftId: null, dest: "preview" }).kept, true);

// Flow menu on an unsaved design: work kept, nothing written.
assert.deepStrictEqual(autoSave({ draftId: null }), { kept: true, wrote: null });
// Flow menu on a design that ALREADY has a row: keep updating it, or edits made
// after a render would be silently dropped on the way to Design/Quote.
assert.deepStrictEqual(autoSave({ draftId: "row-1" }), { kept: true, wrote: "row-1" });
// Generate needs a row to hang the render on — the one automatic create.
assert.deepStrictEqual(autoSave({ draftId: null, create: true }), { kept: true, wrote: "new-row" });
// The work is never lost, whichever branch runs.
for (const c of [{ draftId: null }, { draftId: "row-1" }, { draftId: null, create: true }])
  assert.strictEqual(autoSave(c).kept, true, "in-progress work must always be kept");

console.log("drafts: rows are created only by Save draft or Generate; work is always kept");

// ── The render key, and what it is still for ─────────────────────────────────
// contexts/DesignSession.tsx RENDER_KEY_FIELDS + app/configure.tsx
// handleGenerate. Two bugs once compounded into "editing a dimension does
// nothing": the roof-only footprint was not IN the key, and Preview shared
// Generate's reuse branch, so a config the rep had just edited bounced them
// back to the render they already had.
//
// That reuse branch is GONE (2026-09-02). Generate always generates: the model
// is stochastic, so a second draw of the same configuration is a real thing to
// want after a bad one, and it used to be reachable only by nudging a dimension
// and putting it back. The key stays, because it still decides the wording of
// the spend confirmation and still rides onto the checkpoint.
const RENDER_KEY_FIELDS = [
  "photoUri", "box_x1", "box_y1", "box_x2", "box_y2", "productLineId",
  "wallSystem", "selectedOptions", "wallData", "screenOptions", "roofStyle",
  "roofOnlySubStyle", "roofOnlyWidthIn", "roofOnlyDepthIn",
  "roofOnlyWallHeightIn", "underExistingShape", "wallCombo",
  "includeGableWings", "mountHeight", "wallColor", "projectionDistance",
  "wall_corners",
];
const renderKey = (p) => RENDER_KEY_FIELDS.map((f) => String(p[f] ?? "")).join("|~|");

// All four roof-only dimensions change the picture, so all four change the key.
const roofOnly = {
  roofStyle: "roof_only", roofOnlySubStyle: "studio",
  roofOnlyWidthIn: "96", roofOnlyDepthIn: "72",
  roofOnlyWallHeightIn: "72", mountHeight: "7",
};
const base = renderKey(roofOnly);
for (const f of ["roofOnlyWidthIn", "roofOnlyDepthIn", "roofOnlyWallHeightIn", "mountHeight"]) {
  const nudged = { ...roofOnly, [f]: String(Number(roofOnly[f]) + 1) };
  assert.notStrictEqual(renderKey(nudged), base, `${f} must invalidate the render`);
}
// Things that do NOT change the picture still must not: the quote's own fields
// are what make "renamed the customer" not cost a generation.
for (const f of ["customerName", "customerEmail", "notes", "lineItems"]) {
  assert.strictEqual(renderKey({ ...roofOnly, [f]: "changed" }), base, `${f} must NOT re-render`);
}

// Where each button goes. There is no early return any more, so the ONLY thing
// deciding the destination is which button was pressed — not the key, not
// whether a render already exists. A render is reached by navigating to it
// (the flow menu's Design step), never as a side effect of pressing Generate.
// Takes the key and the previous render on purpose, and ignores both — that is
// the invariant. Re-add a branch on either and this sweep fails.
//
// Three destinations now (2026-09-22). The two FREE ones are the same screen:
// `view=3d` is what tells it to open the viewer instead of rendering the
// composite, so a pathname check alone would grade them as the same button.
const destination = (dest, _key, _last) => ({
  pathname: dest === "generate" ? "/generate" : "/preview",
  view: dest === "scene" ? "3d" : "",
});
const last = { key: base, renderUrls: ["u"] };
const moved = renderKey({ ...roofOnly, roofOnlyDepthIn: "73" });
for (const key of [base, moved])
  for (const l of [null, last, { key: base, renderUrls: [] }]) {
    assert.deepStrictEqual(destination("generate", key, l),
      { pathname: "/generate", view: "" }, "Generate always generates");
    assert.deepStrictEqual(destination("preview", key, l),
      { pathname: "/preview", view: "" }, "the photo check always draws the composite");
    assert.deepStrictEqual(destination("scene", key, l),
      { pathname: "/preview", view: "3d" }, "the 3D look is the preview route, viewer only");
  }

// The key's surviving job: which confirmation the rep sees before spending.
// Both branches must ASK — the reuse short-circuit used to be what stopped a
// double-tap costing money, and removing it puts that entirely on the modal.
const confirmsBeforeSpending = (dest, l) =>
  !!(dest === "generate" && l && l.renderUrls.length > 0);
const unchanged = (key, l) => !!l && l.key === key;
assert.strictEqual(confirmsBeforeSpending("generate", last), true, "a re-draw must be confirmed");
for (const dest of ["preview", "scene"])
  assert.strictEqual(confirmsBeforeSpending(dest, last), false,
    `${dest} spends nothing, so it must never ask`);
assert.strictEqual(
  confirmsBeforeSpending("generate", null), false,
  "the first render of a design has nothing to replace, so it must not nag",
);
assert.strictEqual(
  confirmsBeforeSpending("generate", { key: base, renderUrls: [] }), false,
  "a render that produced no urls is not a render",
);
assert.strictEqual(unchanged(base, last), true, "same config → 'nothing has changed' wording");
assert.strictEqual(unchanged(moved, last), false, "changed config → 'replaces your render' wording");
assert.strictEqual(unchanged(base, null), false, "no previous render to compare against");

console.log(
  "render key: all four roof-only dims count; nothing reuses a render, the key only picks the confirm",
);

// ── STRUCTURAL: the three buttons, and the one that must not render ──────────
// The block above is a MIRROR, so it cannot see the real call sites. What goes
// wrong here is a button wired to the wrong destination — which looks correct
// on screen right up until the 3D button spends a credit, or the 3D route sits
// waiting on a Puppeteer render it was supposed to skip.
const configureSrc = readFileSync("app/configure.tsx", "utf8");
for (const dest of ["preview", "scene", "generate"])
  assert.ok(
    configureSrc.includes(`handleGenerate("${dest}")`),
    `configure.tsx must have a button for the ${dest} destination`,
  );
assert.ok(
  !/handleGenerate\((true|false)\)/.test(configureSrc),
  "the old boolean destination is gone; a stray true would spend credits",
);
assert.ok(
  configureSrc.includes('create: dest === "generate"'),
  "only the paid destination may create a session row",
);
assert.ok(
  configureSrc.includes('view: dest === "scene" ? "3d" : ""'),
  "the 3D destination is carried by view=3d and nothing else",
);

// preview.tsx: on the 3D route the composite must be SKIPPED, not merely
// hidden. The screen returns before compositeFor is ever called. Since
// 2026-10-26 the cached and fresh paths are ONE call (services/previewWarm),
// so there is one way in and one early return in front of it.
const previewSrc = readFileSync("app/preview.tsx", "utf8");
const [beforeComposite, ...rest] = previewSrc.split("await compositeFor(");
assert.ok(rest.length === 1, "preview.tsx must still render exactly one composite");
assert.ok(!previewSrc.includes("previewComposite("), "preview.tsx asks the renderer only through compositeFor");
assert.strictEqual(
  (beforeComposite.match(/if \(only3d\)/g) || []).length, 1,
  "the way into the composite must return early on the 3D route",
);

console.log("destinations: three buttons, one screen for the two free ones, no composite in 3D");

// ── Re-plotting the points must not wipe the wall config ─────────────────────
// Mirrors setNumberOfWalls / setWallCombo in hooks/useConfigureState.ts.
// configure.tsx's applyCapturePresets re-asserts the camera's wall count and
// combo AFTER every hydration, so both setters have to treat "the count you
// already have" as a no-op. They used to rebuild unconditionally, which
// restored a saved design and then replaced step 5 with blank walls.
const makeWall = (id) => ({ id, widthIn: "", heightIn: "", units: 1 });
function setNumberOfWalls(prev, n) {
  if (
    prev.numberOfWalls === n &&
    prev.walls.length === n &&
    prev.screenRoom.walls.length === n
  )
    return prev;
  const combo = n === 1 ? null : (prev.wallCombo ?? (n === 2 ? "AB" : "BC"));
  const ids =
    n === 1 ? ["B"] : n === 3 ? ["A", "B", "C"] : combo === "BC" ? ["B", "C"] : ["A", "B"];
  return {
    ...prev,
    numberOfWalls: n,
    wallCombo: combo,
    walls: ids.map(makeWall),
    screenRoom: { walls: ids.map(makeWall) },
  };
}
function setWallCombo(prev, combo) {
  if (prev.numberOfWalls === 3) return { ...prev, wallCombo: combo };
  const ids = combo === "AB" ? ["A", "B"] : ["B", "C"];
  if (
    prev.wallCombo === combo &&
    prev.walls.length === 2 &&
    prev.walls.every((w, i) => w.id === ids[i])
  )
    return prev;
  return { ...prev, wallCombo: combo, walls: ids.map(makeWall), screenRoom: { walls: ids.map(makeWall) } };
}

const configured3 = {
  numberOfWalls: 3,
  wallCombo: "BC",
  walls: [
    { id: "A", widthIn: "112", heightIn: "96", units: 2 },
    { id: "B", widthIn: "248", heightIn: "96", units: 4 },
    { id: "C", widthIn: "112", heightIn: "96", units: 2 },
  ],
  screenRoom: { walls: [makeWall("A"), makeWall("B"), makeWall("C")] },
};
// The camera hands back the same 3 walls and the same combo: keep the work.
assert.strictEqual(
  setNumberOfWalls(configured3, 3), configured3,
  "the same wall count is a no-op, not a rebuild",
);
// The 3-wall combo branch only records the letter pair, so it returns a new
// object — but the walls it carries must be the SAME ones.
const after = setWallCombo(setNumberOfWalls(configured3, 3), "BC");
assert.deepStrictEqual(after.walls, configured3.walls, "re-plotting keeps step 5");

// A real change still rebuilds — that is the point of the setter.
const to2 = setNumberOfWalls(configured3, 2);
assert.strictEqual(to2.walls.length, 2);
assert.strictEqual(to2.walls[0].widthIn, "", "a changed wall count starts fresh");
// Same count, but the walls were emptied (coming back from roof_only): rebuild.
const emptied = { ...configured3, walls: [], screenRoom: { walls: [] } };
assert.strictEqual(setNumberOfWalls(emptied, 3).walls.length, 3);
// A 2-wall design switching sides rebuilds; re-asserting its own side does not.
const configured2 = {
  numberOfWalls: 2,
  wallCombo: "AB",
  walls: [
    { id: "A", widthIn: "120", heightIn: "96", units: 2 },
    { id: "B", widthIn: "180", heightIn: "96", units: 3 },
  ],
  screenRoom: { walls: [makeWall("A"), makeWall("B")] },
};
assert.strictEqual(setWallCombo(configured2, "AB"), configured2, "same combo is a no-op");
assert.strictEqual(setWallCombo(configured2, "BC").walls[0].widthIn, "", "a real switch rebuilds");

console.log("re-plotting points keeps the wall config; a real change still rebuilds");

// ── A BROWSER REFRESH is a re-entry path too (2026-09-13) ───────────────────
// DesignSession is in-memory only, so refreshing on /configure wipes it. The
// config re-hydrates from the row, but nothing told the context a render EXISTS
// — and FlowNav gates Design on lastRender and Quote on lastRender||quoteDraft,
// so both greyed out and the rep was stranded on the configurator with no way
// back to work they were looking at seconds earlier.
//
// Mirrors the seeding block in app/configure.tsx's fetchDraft.
const seedAfterRefresh = (ctx, draft) => {
  const urls = (
    draft.render_urls?.length
      ? draft.render_urls
      : draft.render_url
        ? [draft.render_url]
        : []
  ).filter(Boolean);
  if (ctx.lastRender || urls.length === 0) return ctx; // nothing missing to fill
  // Derived SERVER-SIDE now: draft/load sends active_render_key and drops the
  // checkpoints array, which reaches 326KB on a row whose render_key embeds a
  // base64 data-uri photo.
  const activeKey = draft.active_render_key ?? "";
  return {
    ...ctx,
    draftId: draft.id,
    lastRender: { key: activeKey, sessionId: draft.id, renderUrls: urls },
    furthestStep: FLOW_STEPS.length - 1,
    photoUri: ctx.photoUri || draft.house_photo_url || "",
  };
};

const FRESH = {
  draftId: null, lastRender: null, furthestStep: 0,
  photoUri: "", capture: null, draftState: null, quoteDraft: null,
};
// The real Blair row: two checkpoints, V2 active.
const blair = {
  id: "78c4c853",
  render_url: "https://x/r1.jpg",
  render_urls: ["https://x/r1.jpg"],
  house_photo_url: "https://x/house.jpg",
  active_checkpoint: "1189c536",
  active_render_key: "k-v2",
};

// A cold refresh fills the context, and Design + Quote unlock.
{
  const s = seedAfterRefresh(FRESH, blair);
  assert.strictEqual(s.draftId, "78c4c853");
  assert.strictEqual(s.lastRender.renderUrls.length, 1);
  assert.strictEqual(s.lastRender.key, "k-v2", "the key must come from the ACTIVE checkpoint");
  assert.strictEqual(s.photoUri, "https://x/house.jpg");
  for (const step of FLOW_STEPS) {
    const idx = FLOW_STEPS.indexOf(step);
    const blocked =
      (step.route === "/editor" && !s.lastRender) ||
      (step.route === "/quote" && !s.lastRender && !s.quoteDraft);
    assert.ok(!blocked, `${step.route} still blocked after a refresh`);
    assert.ok(idx <= s.furthestStep, `${step.route} not reachable after a refresh`);
  }
}

// ADDITIVE, never destructive. The forward path (camera -> configure) can also
// carry a params.draftId while the context holds a capture the rep just
// plotted; enterSavedSession would CLEAR it, so this must not run at all once a
// render is already known.
{
  const mid = { ...FRESH, lastRender: { key: "live", sessionId: "78c4c853", renderUrls: ["https://x/live.jpg"] },
                photoUri: "file:///local.jpg", capture: { wallCorners: "{}" } };
  const s = seedAfterRefresh(mid, blair);
  assert.strictEqual(s, mid, "must not touch a context that already has a render");
  assert.strictEqual(s.capture.wallCorners, "{}", "the just-plotted capture survives");
  assert.strictEqual(s.photoUri, "file:///local.jpg", "the local photo is not replaced");
}

// A render-less draft seeds nothing — Design has nothing to show, and claiming
// otherwise would unlock a step that then renders an empty gallery.
{
  const s = seedAfterRefresh(FRESH, { id: "x", render_urls: [], render_url: null });
  assert.strictEqual(s, FRESH);
}

// A row with no key degrades to an empty one rather than throwing. Seeding ""
// makes the design compare as CHANGED — wrong, but recoverable; throwing would
// break the configurator open.
{
  const s = seedAfterRefresh(FRESH, { id: "y", render_url: "https://x/a.jpg" });
  assert.strictEqual(s.lastRender.key, "");
  assert.strictEqual(s.lastRender.renderUrls.length, 1);
}

console.log("session revisit: a browser refresh on configure re-seeds the flow");

// Opening a saved design seeds its CONFIG too, so the Examples filter is right
// on whatever screen the rep lands on first (user, 2026-10-25: from session ->
// View quote it opened unfiltered until a trip through the configurator).
{
  const ds = readFileSync("contexts/DesignSession.tsx", "utf8");
  const fn = ds.slice(ds.indexOf("const enterSavedSession"), ds.indexOf("const enterSavedSession") + 1500);
  assert.match(fn, /const rowState = row\.draft_state \?\? null;/, "reads the row's config");
  assert.match(fn, /if \(row\.id === draftId\) \{\s*if \(rowState && !draftState\) setDraftState\(rowState\);\s*return;/,
    "the same design still gains its config when it arrived from Home's list without one");
  assert.match(fn, /setLocalId\(newLocalId\(\)\);\s*setDraftState\(rowState\);/, "a new design takes its own config, never null");
  assert.match(readFileSync("app/quote.tsx", "utf8"), /enterSavedSession\(data\)/, "the quote seeds from its row");
  assert.match(readFileSync("app/editor.tsx", "utf8"), /if \(!draftState\) enterSavedSession\(s\)/, "the editor seeds from its row");
  assert.match(readFileSync("components/ExamplesSheet.tsx", "utf8"), /draftState as unknown as ConfigureState/, "Examples reads that copy");
}
console.log("session revisit: a saved design's config reaches the Examples filter on every screen");
