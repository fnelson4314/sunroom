// SEE THE AR "SEE IT IN THE YARD" DRAWING WITHOUT A DEVICE.
//
//   node scripts/ar-design-preview.mjs <outdir> [case,case] [--ref] [--open] [--fov 34]
//
// The browser stand-in for the AR view (EXPO_PUBLIC_FAKE_AR) draws nothing, so
// this renders utils/arCapture.ts designShapes() the way
// modules/sightline-ar/ios/SightlineArView.swift does: fills unlit, drawn
// without writing depth (a `solid` fill writes it, as builds from 2026-12-10
// do), then the lines as tubes on top. A stand-in yard sits behind it: lawn,
// sky, a house wall (an L of house for a corner room). Two views per case,
// from the yard's front-left and straight on, in <outdir>/<case>.png.
//
// --ref also renders the 3D view (sunroom-backend/sunroom-3d/scene.html in
// viewer mode, r128 from vendor-three.min.js) from the same two spots, in
// <outdir>/<case>.ref.png, so the AR drawing can be matched to it.
//
// --open also draws every door and operable window opened, as a tap in the
// yard opens it (designParts motions), in <outdir>/<case>.open.png.
//
// Needs Playwright's Chromium (preinstalled in cloud sessions).
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createRequire } from "node:module";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCENE_DIR = path.resolve(APP, "../sunroom-backend/sunroom-3d");
const require = createRequire(path.join(APP, "package.json"));
const ts = require("typescript");
const { chromium } = require("playwright");

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const positional = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1] === "--fov"));
const out = positional[0];
if (!out) {
  console.error("usage: node scripts/ar-design-preview.mjs <outdir> [case,case] [--ref] [--open] [--fov 34]");
  process.exit(1);
}
const only = positional[1]?.split(",");
const FOV = Number(opt("--fov", "60"));
mkdirSync(out, { recursive: true });

// utils/arCapture.ts imports nothing, so it runs as plain transpiled JS.
const A = (() => {
  const mod = { exports: {} };
  const src = readFileSync(path.join(APP, "utils/arCapture.ts"), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  new Function("module", "exports", js)(mod, mod.exports);
  return mod.exports;
})();
const FT = 0.3048;

// ── The cases: Configure state (ArDesignSource) and the matching scene.html walls ──
const wall = (id, widthIn, panelTypes, extra = {}) => ({
  id, widthIn: String(widthIn), heightIn: extra.heightIn ?? "96", units: panelTypes.length, panelTypes,
  unitWidths: [], unitTransomHeights: [], unitKneewallHeights: [],
  unitMaterials: panelTypes.map(() => ({ kneewall: "solid", transom: "glass" })),
  unitSlideDirs: panelTypes.map((_, i) => (i % 2 ? "right" : "left")), ...extra,
});
const base = {
  roofOnlySubStyle: null, wallColor: "white", defaultKneewallHeightIn: "", defaultTransomHeightIn: "",
  roofOnlyWidthIn: "", roofOnlyDepthIn: "", roofOnlyWallHeightIn: "", mountHeight: "",
};
const GG = (count) => ({ gableGlass: { glassType: "uninsulated", ...(count ? { count } : null) } });
const OPER3 = ["oper_tk", "fixed_tk", "oper_tk"];
const CASES = {
  "3wall-studio": { ...base, roofStyle: "studio", numberOfWalls: 3, mountHeight: "126",
    walls: [wall("A", 144, OPER3, GG()), wall("B", 192, ["oper_tk", "door_t", "fixed_tk", "oper_tk"]), wall("C", 144, OPER3, GG())] },
  "3wall-gable": { ...base, roofStyle: "gable", numberOfWalls: 3, mountHeight: "150",
    walls: [wall("A", 144, ["fixed_kneewall", "oper_kneewall", "fixed_kneewall"]), wall("B", 192, ["oper_tk", "door", "fixed_tk", "oper_tk"], GG(4)), wall("C", 144, ["fixed_kneewall", "oper_kneewall", "fixed_kneewall"])] },
  "2wall-AB-gable": { ...base, roofStyle: "gable", numberOfWalls: 2, wallCombo: "AB", mountHeight: "144",
    walls: [wall("A", 144, ["oper_tk", "oper_tk"]), wall("B", 192, ["oper_tk", "door_t", "oper_tk"], GG(2))] },
  "2wall-BC-gable": { ...base, roofStyle: "gable", numberOfWalls: 2, wallCombo: "BC", mountHeight: "144",
    walls: [wall("B", 144, ["oper_tk", "oper_tk"], GG(2)), wall("C", 192, ["oper_tk", "door_t", "oper_tk"])] },
  "2wall-AB-studio": { ...base, roofStyle: "studio", numberOfWalls: 2, wallCombo: "AB", mountHeight: "120",
    walls: [wall("A", 144, ["oper_tk", "oper_tk"], GG(2)), wall("B", 192, ["oper_tk", "door_t", "oper_tk"])] },
  "2wall-BC-studio": { ...base, roofStyle: "studio", numberOfWalls: 2, wallCombo: "BC",
    walls: [wall("B", 144, ["oper_tk", "oper_tk"]), wall("C", 192, ["oper_tk", "door_t", "oper_tk"], GG())] },
  "1wall-nook": { ...base, roofStyle: "studio", numberOfWalls: 1, walls: [wall("B", 120, ["oper_tk", "oper_tk"])] },
  "under-existing": { ...base, roofStyle: "under_existing", numberOfWalls: 3,
    walls: [wall("A", 144, ["oper_kneewall", "oper_kneewall"]), wall("B", 192, ["oper_kneewall", "door", "oper_kneewall"]), wall("C", 144, ["oper_kneewall", "oper_kneewall"])] },
  "patio-cover": { ...base, roofStyle: "roof_only", roofOnlySubStyle: "studio", roofOnlyWidthIn: "240", roofOnlyDepthIn: "144", roofOnlyWallHeightIn: "108", roofOnlyFrontPosts: "3", numberOfWalls: 3, walls: [] },
  "patio-gable": { ...base, roofStyle: "roof_only", roofOnlySubStyle: "gable", roofOnlyWidthIn: "240", roofOnlyDepthIn: "144", roofOnlyWallHeightIn: "108", roofOnlyGableSolid: true, numberOfWalls: 3, walls: [] },
  "screen-room": { ...base, roofStyle: "studio", numberOfWalls: 3, selectedProductLine: { wall_system: "2_inch" }, walls: [],
    screenRoom: {
      walls: ["A", "B", "C"].map((id) => ({ id, widthIn: id === "B" ? "192" : "144", heightIn: "96", unitWidths: [], unitTypes: id === "B" ? ["screen", "screen", "door", "screen"] : ["screen", "screen", "screen"] })),
      kneewall: { enabled: true, heightIn: "24" }, transom: { enabled: false, heightIn: "" },
    } },
  // 9 ft walls: a door under a transom fills up to it, as in the 3D view (a
  // 6' 8" door left a second, thin band under the transom, 2026-12-10).
  "tall-doors": { ...base, roofStyle: "studio", numberOfWalls: 3, mountHeight: "138",
    walls: [wall("A", 144, OPER3, { heightIn: "108", ...GG() }),
      wall("B", 216, ["oper_tk", "door_t", "door_t", "door", "oper_tk"], { heightIn: "108", unitTransomHeights: ["12", "12", "12", "", "12"], unitDoorStyles: ["sliding", "sliding", "hinged", "sliding", "sliding"] }),
      wall("C", 144, OPER3, { heightIn: "108", ...GG() })] },
  // A screen room's doors are 7 ft; the wall above is the door's own transom.
  "tall-screen": { ...base, roofStyle: "studio", numberOfWalls: 3, selectedProductLine: { wall_system: "2_inch" }, walls: [],
    screenRoom: {
      walls: ["A", "B", "C"].map((id) => ({ id, widthIn: id === "B" ? "192" : "144", heightIn: "108", unitWidths: [], unitTypes: id === "B" ? ["screen", "door", "storm", "screen"] : ["screen", "screen", "screen"] })),
      kneewall: { enabled: true, heightIn: "24" }, transom: { enabled: false, heightIn: "" },
    } },
  "tall-screen-transom": { ...base, roofStyle: "studio", numberOfWalls: 3, selectedProductLine: { wall_system: "2_inch" }, walls: [],
    screenRoom: {
      walls: ["A", "B", "C"].map((id) => ({ id, widthIn: id === "B" ? "192" : "144", heightIn: "108", unitWidths: [], unitTypes: id === "B" ? ["screen", "door", "storm", "screen"] : ["screen", "screen", "screen"] })),
      kneewall: { enabled: true, heightIn: "24" }, transom: { enabled: true, heightIn: "18" },
    } },
  // Gable screen room, transom on: on the gable wall it is the gable's flat
  // base, and the doors are still 7 ft under their own transom.
  "screen-gable-transom": { ...base, roofStyle: "gable", numberOfWalls: 3, mountHeight: "156", selectedProductLine: { wall_system: "2_inch" }, walls: [],
    screenRoom: {
      walls: ["A", "B", "C"].map((id) => ({ id, widthIn: id === "B" ? "192" : "144", heightIn: "108", unitWidths: [], unitTypes: id === "B" ? ["screen", "door", "storm", "screen"] : ["screen", "screen", "screen"], gableGlass: id === "B" ? { glassType: "screen" } : null })),
      kneewall: { enabled: true, heightIn: "24" }, transom: { enabled: true, heightIn: "12" },
    } },
  // The same on a studio's wings (walls A and C carry them).
  "screen-wings-transom": { ...base, roofStyle: "studio", numberOfWalls: 3, mountHeight: "138", selectedProductLine: { wall_system: "2_inch" }, walls: [],
    screenRoom: {
      walls: ["A", "B", "C"].map((id) => ({ id, widthIn: id === "B" ? "192" : "144", heightIn: "108", unitWidths: [], unitTypes: id === "B" ? ["screen", "door", "storm", "screen"] : ["screen", "door", "screen"], gableGlass: id === "B" ? null : { glassType: "screen" } })),
      kneewall: { enabled: true, heightIn: "24" }, transom: { enabled: true, heightIn: "12" },
    } },
  // Every kind of swing door, for --open: French (two leaves in), entry (in),
  // storm (out) and a slider.
  "swing-doors": { ...base, roofStyle: "studio", numberOfWalls: 3, mountHeight: "126",
    walls: [wall("A", 144, ["oper_kneewall", "oper_kneewall"]),
      wall("B", 240, ["door", "door", "door", "door"], { unitWidths: ["72", "36", "36", "72"], unitDoorStyles: ["french", "entry", "storm", "sliding"], unitHandleSides: ["right", "left", "right", "left"] }),
      wall("C", 144, ["oper_kneewall", "oper_kneewall"])] },
  "deck-studio": { ...base, roofStyle: "studio", numberOfWalls: 3, mountHeight: "126", __deckFt: 3,
    walls: [wall("A", 144, OPER3, GG()), wall("B", 192, ["oper_tk", "door_t", "fixed_tk", "oper_tk"]), wall("C", 144, OPER3, GG())] },
};

// The same design as scene.html's payload (tests/test_door_swing.js builds it the same way).
function scenePayload(s, eye, at, aspect) {
  const screen = !!s.screenRoom;
  // A screen room's units as useConfigureState sends them: doors 7 ft, the
  // wall above them the door's own transom; the room transom on the rest.
  const DOOR_MAX_IN = 84;
  const src = screen
    ? s.screenRoom.walls.map((w) => {
        const tr = s.screenRoom.transom;
        // screenGableFlatIn: on the wall carrying the gable or a wing the
        // transom is that shape's flat base, off the top of the wall.
        const carries = (w.id === "B" && s.roofStyle === "gable") || (w.id !== "B" && s.roofStyle === "studio");
        const flat = tr?.enabled && w.gableGlass && carries ? Math.min(Number(tr.heightIn) || 0, Number(w.heightIn) / 2) : 0;
        const band = tr?.enabled && !flat ? Number(tr.heightIn) || 0 : 0;
        const over = Math.max(0, Number(w.heightIn) - flat - DOOR_MAX_IN);
        return {
          id: w.id, widthIn: w.widthIn, heightIn: w.heightIn,
          panelTypes: w.unitTypes.map((t) =>
            t === "storm" ? (over ? "door_t" : "door") : t === "door" ? (over ? "screen_door_t" : "screen_door") : band ? "screen_t" : "screen"),
          unitTransomHeights: w.unitTypes.map((t) => (t === "door" || t === "storm" ? over : band)),
          unitDoorStyles: w.unitTypes.map((t) => (t === "storm" ? "storm" : "hinged")),
          transomMat: "screen",
          gableGlass: w.gableGlass ?? null,
          gableFlatIn: flat,
        };
      })
    : s.walls;
  const cover = s.roofStyle === "roof_only";
  const walls = cover
    ? ["A", "B", "C"].map((id) => ({ wall_id: id, width_in: Number(id === "B" ? s.roofOnlyWidthIn : s.roofOnlyDepthIn), height_in: Number(s.roofOnlyWallHeightIn), frame_width_in: 3, units: [], gable_glass: null, gable_flat_in: 0 }))
    : src.map((w) => ({
        wall_id: w.id, width_in: Number(w.widthIn), height_in: Number(w.heightIn) || 96, frame_width_in: 3,
        units: w.panelTypes.map((pt, i) => ({ panel_type: pt, width_in: Number(w.widthIn) / w.panelTypes.length, door_style: w.unitDoorStyles?.[i] || "sliding", transom_mat: w.transomMat || "glass", kneewall_mat: "solid", transom_h_in: Number(w.unitTransomHeights?.[i]) || 0, kneewall_h_in: 0, slide_dir: i % 2 ? "right" : "left" })),
        split_transom: false, split_kneewall: false, gable_flat_in: w.gableFlatIn || 0, gable_glass: w.gableGlass ?? null,
        solid_style: "panel", kneewall_solid_style: "panel", transom_solid_style: "panel",
      }));
  const bW = walls.find((w) => w.wall_id === "B") ?? walls[0];
  const side = walls.find((w) => w.wall_id !== "B");
  const combo = s.numberOfWalls === 1 ? "B" : s.numberOfWalls === 2 ? s.wallCombo : "ABC";
  const H = cover ? Number(s.roofOnlyWallHeightIn) / 12 : bW.height_in / 12;
  return {
    viewer: true,
    camera: { position: { x: eye[0], y: eye[1], z: eye[2] }, target: { x: at[0], y: at[1], z: at[2] }, up: { x: 0, y: 1, z: 0 }, fovY: FOV, aspect, near: 0.1, far: 500, solvedHeight: H },
    walls,
    roof: { style: cover ? s.roofOnlySubStyle : s.roofStyle, width_in: bW.width_in, depth_in: side?.width_in ?? 0, wall_height_in: bW.height_in, mount_height_in: Number(s.mountHeight || 0), colour: "white" },
    frameColour: s.wallColor ?? "white", photoW: 700, photoH: 640, wallCombo: combo, threeWall: s.numberOfWalls === 3, singleWall: s.numberOfWalls === 1,
    dropFt: 0, roofline: null, includeGableWings: s.roofStyle !== "under_existing", repaintMode: "gpt", isScreenRoom: screen,
    screenOptions: screen ? { kneewall: { enabled: !!s.screenRoom.kneewall?.enabled, heightIn: Number(s.screenRoom.kneewall?.heightIn || 0) } } : null,
    roofOnly: cover, roofOnlyRoof: s.roofOnlySubStyle ?? "studio", roofOnlyPostFt: H,
    roofOnlyOpts: cover ? { postCount: Number(s.roofOnlyFrontPosts || 2), solidStyle: "panel", gableSolid: !!s.roofOnlyGableSolid, ceiling: "white", gutter: false } : null,
    ...(s.__deckFt ? { deck: { elevIn: s.__deckFt * 12, bWidthIn: Number(bW.width_in) } } : null),
  };
}

const PAGE = `<!doctype html><html><body style="margin:0;background:#000">
<script type="importmap">{"imports":{"three":"http://x/three.module.js"}}</script>
<script type="module">
import * as THREE from "three";
window.draw = (job, views, fov) => {
  const W = 1400, H = 640;
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H); r.setPixelRatio(1); document.body.innerHTML = ""; document.body.appendChild(r.domElement);
  r.autoClear = false; r.setClearColor(0x9cc3e4);
  const scene = new THREE.Scene();
  // The yard is lit, like the camera picture behind the drawing.
  scene.add(new THREE.HemisphereLight(0xdfefff, 0x445522, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(-6, 12, 9); scene.add(sun);
  const g = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshLambertMaterial({ color: 0x6f8a4a }));
  g.rotation.x = -Math.PI / 2; g.position.y = -0.005; scene.add(g);
  const houseMat = new THREE.MeshLambertMaterial({ color: 0xc9bfae }), roofMat = new THREE.MeshLambertMaterial({ color: 0x55504a });
  const hh = Math.max(job.H + 1.2, 3.6);
  const box = (x0, x1, z0, z1) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, hh, z1 - z0), houseMat); m.position.set((x0 + x1) / 2, hh / 2, (z0 + z1) / 2); scene.add(m);
    const t = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 + 0.6, 0.25, z1 - z0 + 0.6), roofMat); t.position.set((x0 + x1) / 2, hh + 0.12, (z0 + z1) / 2); scene.add(t);
  };
  if (job.kind === "corner") { box(-8, job.W, -8, 0); box(job.W, job.W + 8, -8, job.D + 6); }
  else if (job.kind === "nook") { box(-8, job.W + 8, -8, -1.5); box(-8, 0, -1.5, 0); box(job.W, job.W + 8, -1.5, 0); }
  else box(-8, job.W + 8, -8, 0);
  for (const s of job.shapes) {
    if (s.kind === "fill") {
      const p = s.points, pos = [];
      for (let i = 1; i + 1 < p.length; i++) pos.push(...p[0], ...p[i], ...p[i + 1]);
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      const solid = !!s.solid;
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: s.color, transparent: !solid, opacity: solid ? 1 : s.opacity, side: THREE.DoubleSide, depthWrite: solid }));
      m.renderOrder = solid ? 5 : 10; scene.add(m);
    } else {
      const mat = new THREE.MeshBasicMaterial({ color: s.color });
      for (let i = 0; i + 1 < s.points.length; i++) {
        const a = new THREE.Vector3(...s.points[i]), b = new THREE.Vector3(...s.points[i + 1]);
        const L = a.distanceTo(b); if (L < 1e-4) continue;
        const c = new THREE.Mesh(new THREE.CylinderGeometry(s.width / 2, s.width / 2, L, 10), mat);
        c.position.copy(a.clone().add(b).multiplyScalar(0.5));
        c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        c.renderOrder = 20; scene.add(c);
      }
    }
  }
  r.clear();
  views.forEach((v, i) => {
    const cam = new THREE.PerspectiveCamera(fov, W / views.length / H, 0.05, 200);
    cam.position.set(...v.eye); cam.lookAt(...v.at);
    r.setViewport((W / views.length) * i, 0, W / views.length, H); r.setScissor((W / views.length) * i, 0, W / views.length, H); r.setScissorTest(true);
    r.clear(); r.render(scene, cam);
  });
};
window.ready = true;
</script></body></html>`;

const b = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await b.newPage({ viewport: { width: 1400, height: 640 } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
await page.route("http://x/**", (route) => {
  const f = route.request().url().replace("http://x/", "");
  route.fulfill({ contentType: "text/javascript", body: readFileSync(path.join(APP, "node_modules/three/build", f), "utf8") });
});
await page.route("http://page/", (route) => route.fulfill({ contentType: "text/html", body: PAGE }));
await page.goto("http://page/");
await page.waitForFunction(() => window.ready);

const refPage = flag("--ref") ? await b.newPage({ viewport: { width: 700, height: 640 } }) : null;
if (refPage) {
  await refPage.route("https://cdnjs.cloudflare.com/**", (r) => r.fulfill({ contentType: "text/javascript", body: readFileSync(path.join(SCENE_DIR, "vendor-three.min.js"), "utf8") }));
  await refPage.route("**/fonts.googleapis.com/**", (r) => r.abort());
  const html = readFileSync(path.join(SCENE_DIR, "scene.html"), "utf8");
  await refPage.route("http://scene/**", (r) => r.fulfill({ contentType: "text/html", body: html }));
}

for (const [name, s] of Object.entries(CASES)) {
  if (only && !only.includes(name)) continue;
  const d = A.arDesignFrom(s, s.__deckFt ?? 0);
  if ("issue" in d) { console.log(name, d.issue); continue; }
  // A room whose frame IS the world: x along the house, z out to the yard, metres.
  const c = Math.hypot(d.W, d.D);
  const room = d.kind === "corner"
    ? { kind: "corner", ends: [[0, 0, 0], [d.W * FT, 0, d.D * FT]], out: [-d.D / c, 0, d.W / c], W: d.W, D: d.D, H: d.H, slide: 0 }
    : { kind: d.kind, ends: [[0, 0, 0], [d.W * FT, 0, 0]], out: [0, 0, 1], W: d.W, D: d.D, H: d.H, slide: 0 };
  const job = { kind: d.kind, W: d.W * FT, D: d.D * FT, H: d.H * FT, shapes: A.designShapes(room, d) };
  const at = [job.W / 2, job.H * 0.6, job.D / 2];
  const views = d.kind === "corner"
    ? [{ eye: [-4.5, 1.6, job.D + 7], at }, { eye: [job.W / 2 - 1, 1.6, job.D + 9], at }]
    : [{ eye: [-4, 1.6, job.D + 8], at }, { eye: [job.W / 2, 1.6, job.D + 9], at }];
  await page.evaluate(([j, v, f]) => window.draw(j, v, f), [job, views, FOV]);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  console.log("drew", name, job.shapes.length, "shapes");
  if (flag("--open")) {
    const { shapes, motions } = A.designParts(room, d);
    const all = Object.fromEntries(motions.map((m) => [m.unit, 1]));
    await page.evaluate(([j, v, f]) => window.draw(j, v, f), [{ ...job, shapes: A.openShapes(shapes, motions, all) }, views, FOV]);
    await page.screenshot({ path: path.join(out, `${name}.open.png`) });
    console.log("opened", name, Object.keys(all).length, "units");
  }
  if (!refPage) continue;
  const shots = [];
  for (const v of views) {
    const ft = (p) => p.map((x) => x / FT);
    const payload = scenePayload(s, ft(v.eye), ft(v.at), 700 / 640);
    await refPage.goto("http://scene/scene.html?config=" + encodeURIComponent(Buffer.from(JSON.stringify(payload)).toString("base64")), { waitUntil: "domcontentloaded" });
    await refPage.waitForFunction(() => window.__viewerReady === true || window.__error !== undefined, null, { timeout: 90000 }).catch(() => console.log(name, "3D view timed out"));
    await refPage.waitForTimeout(800);
    const err = await refPage.evaluate(() => window.__error);
    if (err) console.log(name, "3D view error", err);
    shots.push((await refPage.screenshot()).toString("base64"));
  }
  await page.setContent(`<body style="margin:0;display:flex">${shots.map((s) => `<img src="data:image/png;base64,${s}">`).join("")}</body>`);
  await page.screenshot({ path: path.join(out, `${name}.ref.png`) });
  await page.goto("http://page/");
  await page.waitForFunction(() => window.ready);
  console.log("3D view", name);
}
await b.close();
