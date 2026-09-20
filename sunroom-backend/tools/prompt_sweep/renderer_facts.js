// What the RENDERER would report for each config in configs.js: which walls
// the camera can see, where every visible door lands across the picture, and
// whether the roof is in view. One JSON array on stdout; renderer chatter is
// silenced. Driven by tools/prompt_sweep.py -- see that file for why.
//
// It calls the REAL solveScene / visibleWalls / doorSpots / roofVisible out of
// server.js rather than mirroring them. A mirror cannot fail when the original
// changes, and test_visible_walls.js has carried a hand copy of visibleWalls
// for a year without ever noticing that roofVisible's call site was passing a
// field that does not exist.
const path = require("node:path");
const R = path.resolve(__dirname, "..", "..", "sunroom-3d");
const {
  solveScene, visibleWalls, doorSpots, roofVisible,
} = require(path.join(R, "server.js"));
const pnp = require(path.join(R, "pnp.js"));

// server.js installs uncaughtException handlers AT IMPORT so one bad render
// never kills the renderer. Inherited here, a throw would be logged and
// swallowed and this would print a partial array as if it were complete.
process.removeAllListeners("uncaughtException");
process.removeAllListeners("unhandledRejection");
process.on("uncaughtException", (e) => { console.error(e); process.exit(1); });
process.on("unhandledRejection", (e) => { console.error(e); process.exit(1); });

const log = console.log;
console.log = () => {};
console.warn = () => {};

const W = 1280, H = 960;
const nrm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const crs = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

// A synthetic capture taken from `eye`, in the tap order camera.tsx stores:
// 4 house corners, then the ground flags. Noiseless, so the solve comes back
// on the money and the only thing under test is what the prompt makes of it.
function capture(eye, WIDE, DEPTH, HGT, kind) {
  const centre = [WIDE / 2, HGT / 2, DEPTH / 2];
  const zc = nrm(eye.map((v, i) => v - centre[i]));
  const xc = nrm(crs([0, 1, 0], zc));
  const yc = crs(zc, xc);
  const Rc = [
    [xc[0], yc[0], zc[0]],
    [xc[1], yc[1], zc[1]],
    [xc[2], yc[2], zc[2]],
  ];
  const world =
    kind === "6pt"
      ? [[0,HGT,0],[WIDE,HGT,0],[WIDE,0,0],[0,0,0],[WIDE,0,DEPTH],[0,0,DEPTH]]
      : kind === "5pt"
        ? [[0,HGT,0],[WIDE,HGT,0],[WIDE,0,0],[0,0,0],[0,0,DEPTH]]
        : [[0,HGT,0],[WIDE,HGT,0],[WIDE,0,0],[0,0,0]];
  return world.map((p) => {
    const [u, v, front] = pnp.projectPoint(eye, Rc, 50, W / H, W, H, p);
    if (!(front > 0)) throw new Error("synthetic point landed behind the camera");
    return [u / W, v / H];
  });
}

async function run(c) {
  const kind =
    c.roofOnly || c.combo === "ABC" ? "6pt" : c.combo === "B" ? "4pt" : "5pt";
  const s = await solveScene({
    photoBase64: null,
    photoW: W,
    photoH: H,
    pts: capture(c.eye, c.WIDE, c.DEPTH, c.HGT, kind),
    threeWall: kind === "6pt",
    singleWall: c.combo === "B",
    wallCombo: c.combo,
    wallData: JSON.stringify(c.walls || []),
    wallSystem: c.wallSystem || "4_inch",
    wallColor: c.wallColor || "white",
    roofStyle: c.roofStyle,
    mountHeight: String((c.HGT + 2) * 12),
    includeGableWings: true,
    repaintMode: "gpt",
    roofOnlyRoof: c.roofOnlySub,
    roofOnlyWidthIn: c.roofOnly ? String(c.WIDE * 12) : undefined,
    roofOnlyDepthIn: c.roofOnly ? String(c.DEPTH * 12) : undefined,
    roofOnlyWallHeightIn: c.roofOnly ? String(c.HGT * 12) : undefined,
    roofOnlyOpts: c.roofOnlyOpts || null,
    screenOptions: c.screenOptions || null,
  });
  const vis = visibleWalls(s.combo, s.dims, s.camParams);
  // roofRise / roofDrawn come back from scene.html in production. There is no
  // browser here, so they are stood in for the way buildRoof decides them:
  // under-existing and the single-wall nook draw no roof at all.
  const drawn = !(c.roofStyle === "under_existing" || c.combo === "B");
  return {
    name: c.name,
    combo: s.combo,
    dims: s.dims,
    cam: {
      x: +s.camParams.position.x.toFixed(2),
      y: +s.camParams.position.y.toFixed(2),
      z: +s.camParams.position.z.toFixed(2),
    },
    visibleWalls: vis,
    doorSpots: doorSpots(s.spec.walls, s.combo, s.dims, s.camParams, vis, W, H),
    roofVisible: roofVisible(
      s.spec.roof.style, s.dims, s.camParams, drawn ? c.rise ?? 3 : 0, drawn,
    ),
    cfg: c,
  };
}

(async () => {
  const out = [];
  for (const c of require(process.argv[2])) {
    try {
      out.push(await run(c));
    } catch (e) {
      out.push({ name: c.name, error: String(e.message), cfg: c });
    }
  }
  log(JSON.stringify(out));
})();
