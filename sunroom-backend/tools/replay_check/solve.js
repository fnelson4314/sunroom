// The node half of tools/replay_check.py: runs the REAL solveScene (camera
// solve, auto-fit, 3-wall roofline trace) for every saved session and writes
// what came out. No browser, no network, no credits.
//
//   node tools/replay_check/solve.js <payloads.json> <results.json>
const fs = require("fs");
const path = require("path");
const { solveScene } = require(path.join(__dirname, "../../sunroom-3d/server.js"));
// server.js installs handlers that swallow errors (CLAUDE.md); fail loudly.
process.removeAllListeners("uncaughtException");
process.on("uncaughtException", (e) => { console.error(e); process.exit(1); });

const [, , inPath, outPath] = process.argv;
const payloads = JSON.parse(fs.readFileSync(inPath, "utf8"));
const out = {};

(async () => {
  const log = console.log, warn = console.warn;
  for (const [id, body] of Object.entries(payloads)) {
    const lines = [];
    console.log = console.warn = (...a) => lines.push(a.join(" "));
    const r = { lines: [] };
    try {
      const s = await solveScene(body);
      r.reprojErr = s.reproErr;
      r.groundErr = s.camParams.groundReprojErr ?? null;
      r.fovY = s.camParams.fovY;
      r.solvedHeight = s.camParams.solvedHeight ?? null;
      r.cam = s.camParams.position ?? null;
      r.clip = s.payload.roofline || null;
      r.dims = [s.dims.wallW_B, s.dims.wallW_C];
      r.underExisting = body.roofStyle === "under_existing";
      r.threeWall = !!body.threeWall;
    } catch (e) {
      r.error = String(e && e.message || e);
    }
    console.log = log; console.warn = warn;
    const fit = lines.map((l) => l.match(/footprint ([\d.]+)x([\d.]+)ft -> ([\d.]+)x([\d.]+)ft/)).find(Boolean);
    // "to" is what was finally DRAWN, not the log line's: an unequal-sided
    // room solves twice and the discarded solve's auto-fit logs too.
    if (fit && r.dims)
      r.stretch = { from: [+fit[1], +fit[2]], to: [+r.dims[0].toFixed(1), +r.dims[1].toFixed(1)] };
    r.lines = lines.filter((l) => /WARNING|front corners/.test(l));
    out[id] = r;
  }
  fs.writeFileSync(outPath, JSON.stringify(out));
  process.exit(0);
})();
