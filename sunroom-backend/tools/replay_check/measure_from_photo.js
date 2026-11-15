// Free experiment: how well does ONE typed measurement + the plotted points
// predict the other dimensions? For every saved 2-wall / 3-wall capture, hold
// one typed number fixed and grid-search the others for the lowest reprojection
// error (same score the shipping auto-fit uses). Compare to what the rep typed.
//   node tools/replay_check/measure_from_photo.js tools/replay_output/payloads.json tools/replay_output/measure.json
// (run replay_check.py first: it writes payloads.json). ~20 min, free.
const path = require("path");
const R3D = path.join(__dirname, "../../sunroom-3d");
const pnp = require(path.join(R3D, "pnp.js"));

// Capture the solver inputs solveScene builds, without changing behaviour.
let captured = null;
for (const [name, threeWall] of [["solveCameraThreeWallAutoFit", true], ["solveCameraAutoFit", false]]) {
  const orig = pnp[name];
  pnp[name] = (pts, dims, w, h) => {
    if (!captured) captured = { pts, dims: { ...dims }, w, h, threeWall };
    return orig(pts, dims, w, h);
  };
}
const { solveScene } = require(path.join(R3D, "server.js"));
process.removeAllListeners("uncaughtException");
process.removeAllListeners("unhandledRejection");

const fs = require("fs");
const [, , inPath, outPath] = process.argv;
const payloads = JSON.parse(fs.readFileSync(inPath, "utf8"));
const score = (c) => c.meanReprojErr + (c.plausibility || 0);

function search(c, fixed) {
  const solve = c.threeWall ? pnp.solveCameraThreeWall : pnp.solveCamera;
  const t = c.dims;
  const ev = (B, C, H) => score(solve(c.pts, { ...t, wallW_B: B, wallW_C: C, wallH: H }, c.w, c.h));
  // Free axes: everything except `fixed`. Coarse grid then two refinements.
  const ranges = { B: [3, 32], C: [4, 36], H: [6, 14] };
  let best = { B: t.wallW_B, C: t.wallW_C, H: t.wallH };
  let step = { B: 2, C: 2, H: 1 };
  for (let pass = 0; pass < 3; pass++) {
    const axes = ["B", "C", "H"].filter((a) => a !== fixed);
    const vals = (a) => {
      const lo = pass === 0 ? ranges[a][0] : Math.max(ranges[a][0], best[a] - step[a] * 2);
      const hi = pass === 0 ? ranges[a][1] : Math.min(ranges[a][1], best[a] + step[a] * 2);
      const out = [];
      for (let v = lo; v <= hi + 1e-9; v += step[a]) out.push(v);
      return out;
    };
    let top = null;
    for (const v0 of vals(axes[0])) for (const v1 of vals(axes[1])) {
      const p = { ...best, [axes[0]]: v0, [axes[1]]: v1 };
      const e = ev(p.B, p.C, p.H);
      if (!top || e < top.e) top = { e, p };
    }
    best = top.p;
    best.err = top.e;
    for (const a of axes) step[a] /= 4;
  }
  return best;
}

(async () => {
  const out = {};
  const log = console.log, warn = console.warn;
  let n = 0;
  for (const [id, body] of Object.entries(payloads)) {
    captured = null;
    console.log = console.warn = () => {};
    try { await solveScene(body); } catch (e) {}
    const c = captured;
    if (!c || !(c.dims.wallW_B > 0) || !(c.dims.wallW_C > 0)) { console.log = log; console.warn = warn; continue; }
    const solve = c.threeWall ? pnp.solveCameraThreeWall : pnp.solveCamera;
    const typedErr = score(solve(c.pts, c.dims, c.w, c.h));
    const t0 = Date.now();
    const r = {
      threeWall: c.threeWall, nPts: c.pts.length, roofStyle: body.roofStyle,
      typed: { B: c.dims.wallW_B, C: c.dims.wallW_C, H: c.dims.wallH }, typedErr,
      fixFront: search(c, "C"),
      fixHeight: search(c, "H"),
    };
    console.log = log; console.warn = warn;
    out[id] = r;
    n++;
    log(`${id.slice(0, 8)} ${c.threeWall ? "3w" : "2w"} typed ${r.typed.C.toFixed(1)}x${r.typed.B.toFixed(1)} h${r.typed.H.toFixed(1)} err ${typedErr.toFixed(1)} | ` +
      `fixFront -> depth ${r.fixFront.B.toFixed(1)} h${r.fixFront.H.toFixed(1)} (${r.fixFront.err.toFixed(1)}px) | ` +
      `fixH -> ${r.fixHeight.C.toFixed(1)}x${r.fixHeight.B.toFixed(1)} (${r.fixHeight.err.toFixed(1)}px) ${Date.now() - t0}ms`);
  }
  fs.writeFileSync(outPath, JSON.stringify(out));
  log(`done: ${n}`);
  process.exit(0);
})();
