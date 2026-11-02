// The two free looks are WARMED while the rep configures (2026-10-26), and the
// buttons read the same caches. What must hold: one upload per photo, one
// request per design, a changed design misses (never served stale), "Try
// again" re-renders, and a failure is retried rather than cached.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const APP_ROOT = new URL("../", import.meta.url);
const src = readFileSync(new URL("./services/previewWarm.ts", APP_ROOT), "utf8");

const calls = { upload: 0, composite: 0, scene: 0, page: 0 };
let failNextComposite = false;
const api = {
  photoUploadName: () => "preview-x.jpg",
  uploadHousePhoto: async (uri) => { calls.upload++; return `https://bucket/${uri}.jpg`; },
  previewComposite: async (c) => {
    calls.composite++;
    if (failNextComposite) { failNextComposite = false; throw new Error("502"); }
    return { url: `https://bucket/comp-${calls.composite}.jpg`, fit: null };
  },
  sceneForViewer: async () => { calls.scene++; return { camera: {} }; },
  sceneViewerHtml: async () => { calls.page++; return "<html></html>"; },
};
const req = (m) =>
  m === "@/services/api" ? api
  : m === "react-native" ? { Image: { prefetch: async () => true }, Platform: { OS: "web" } }
  : (() => { throw new Error("unexpected import " + m); })();
const exports = {};
new Function("exports", "require", "fetch",
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
)(exports, req, async () => ({ ok: false }));
const { lookConfig, compositeFor, sceneFor, durablePhoto, warmLooks, viewerPage } = exports;

const params = { box_x1: "0.1", box_y1: "0.2", box_x2: "0.8", box_y2: "0.9", wallData: "[A]", wall_corners: "{}" };
const c1 = lookConfig(params);
const c2 = lookConfig({ ...params, wallData: "[A,B]" });

// One upload per capture, however many looks ask for it.
await Promise.all([durablePhoto("p1"), durablePhoto("p1"), durablePhoto("p1")]);
assert.equal(calls.upload, 1, "the photo was uploaded more than once");

// The warm-up and the tap share ONE request.
warmLooks("p1", c1);
const a = await compositeFor("p1", c1);
assert.equal(calls.composite, 1, "the tap re-rendered a composite the warm-up already had");
assert.equal(a.photoUrl, "https://bucket/p1.jpg");
await new Promise((r) => setTimeout(r, 0));
const s1 = await sceneFor({ house_photo_url: a.photoUrl, ...c1 });
assert.equal(calls.scene, 1, "the viewer re-solved a scene the warm-up already had");
assert.ok(s1.camera);
await viewerPage(); await viewerPage();
assert.equal(calls.page, 1, "scene.html fetched more than once");

// A changed design MISSES: never the previous design's picture.
const b = await compositeFor("p1", c2);
assert.equal(calls.composite, 2, "a changed design was served the old composite");
assert.notEqual(a.url, b.url);

// "Try again" always re-renders.
await compositeFor("p1", c2, true);
assert.equal(calls.composite, 3, "Try again did not re-render");

// A failure is not cached: the next ask tries again.
const c3 = lookConfig({ ...params, wallData: "[C]" });
failNextComposite = true;
await assert.rejects(compositeFor("p1", c3));
await new Promise((r) => setTimeout(r, 0));
await compositeFor("p1", c3);
assert.equal(calls.composite, 5, "a failed composite was cached");

// preview.tsx and the configurator read the SAME mapping, so their keys match.
assert.equal(JSON.stringify(lookConfig(params)), JSON.stringify(c1));
const pv = readFileSync(new URL("./app/preview.tsx", APP_ROOT), "utf8");
const cf = readFileSync(new URL("./app/configure.tsx", APP_ROOT), "utf8");
assert.ok(pv.includes("lookConfig(params)"), "preview.tsx must build its config with lookConfig");
assert.ok(cf.includes("warmLooks(photoUri, lookConfig("), "configure.tsx must warm with lookConfig");
const sv = readFileSync(new URL("./components/SceneViewer.tsx", APP_ROOT), "utf8");
assert.ok(sv.includes("sceneFor(config)") && sv.includes("viewerPage()"),
  "SceneViewer must read the warm caches");

console.log("preview warm: one upload, one request per design, changes miss, retry re-renders, failures retried");

