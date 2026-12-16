// A 3-WALL UNDER-EXISTING CAPTURE TRACES THE ROOFLINE, LIKE A 2-WALL ONE
// (user, 2026-10-17). It used to be two fixed taps on the roof edge above the
// front corners, which could not follow a studio wing. The trace is stored like
// the 2-wall one, [Top A, ...taps, Top C], and server.js's threeWallTrace turns
// it into the two things the old taps gave: a left-to-right clip chain, and the
// front wall's two top corners for the camera fit (test_roof_edge_fit.js).
//
//   node tests/test_three_wall_trace.js
const assert = require("node:assert");
// Requiring server.js installs handlers that SWALLOW a failed assert (see
// CLAUDE.md); put a failing one back.
const { threeWallTrace } = require("../server.js");
process.removeAllListeners("uncaughtException");
process.on("uncaughtException", (e) => { console.error(e); process.exit(1); });

// 19ac65d7's real capture (test_roof_edge_fit.js), its two roof-edge clicks
// now arriving as a TRACE between the house tops, the way camera.tsx stores it.
const six = [[0.2328, 0.3194], [0.6513, 0.4011], [0.6520, 0.6446], [0.2212, 0.7034],
  [0.7917, 0.6797], [0.3670, 0.7549]];
const bc = [0.7917, 0.3930], ab = [0.3762, 0.2598];

{
  const { chain, roofPts } = threeWallTrace([six[0], ab, bc, six[1]], six);
  assert.deepStrictEqual(roofPts, [bc, ab], "the taps above each flag are the front corners, BC then AB");
  for (let i = 1; i < chain.length; i++) assert.ok(chain[i][0] > chain[i - 1][0], "the clip chain runs left to right");
  // The SAME line the old two taps were clipped to (upperSilhouette, camera.tsx
  // before 2026-10-17): shot from the left, Top A extends the left end, and
  // Top C sits inside the BC corner, hidden behind the front wall, so it drops.
  assert.deepStrictEqual(chain, [six[0], ab, bc], "an old capture re-traced clips exactly as before");
}

// A studio wing over wall C: extra taps up the slope to the house. All kept,
// in x order, and the corners still found.
{
  const wing = [[0.85, 0.30], [0.95, 0.18]];
  const { chain, roofPts } = threeWallTrace([six[0], ab, bc, ...wing, six[1]], six);
  assert.deepStrictEqual(roofPts, [bc, ab]);
  for (const w of wing) assert.ok(chain.includes(w), "every traced wing point is in the clip line");
  for (let i = 1; i < chain.length; i++) assert.ok(chain[i][0] > chain[i - 1][0]);
}

// Taps out of order still give a monotone chain; a trace with nothing near a
// flag leaves the fit alone rather than guessing a corner.
{
  const { chain } = threeWallTrace([six[0], bc, [0.55, 0.22], ab, six[1]], six);
  for (let i = 1; i < chain.length; i++) assert.ok(chain[i][0] > chain[i - 1][0]);
  assert.strictEqual(threeWallTrace([six[0], [0.55, 0.22], six[1]], six).roofPts, null);
}

// b19fc1b5's real capture (2026-10-19): solid wings, the roof traced above
// Top A at the house. That tap is the wing's height at the house (the 3D cut
// needs it); the two front-corner taps are NOT house tops.
{
  const pts = [[0.2729, 0.3213], [0.5397, 0.354], [0.5397, 0.5762], [0.2736, 0.6003], [0.8059, 0.646], [0.4654, 0.7192]];
  const trace = [pts[0], [0.272, 0.2662], [0.4695, 0.2275], [0.81, 0.3069], pts[1]];
  const { roofPts, houseTops } = threeWallTrace(trace, pts);
  assert.deepStrictEqual(roofPts, [[0.81, 0.3069], [0.4695, 0.2275]]);
  assert.deepStrictEqual(houseTops, [[0.272, 0.2662]], "the tap over Top A, and no front corner");
}

console.log("3-wall trace: clip chain left to right, front corners found, wing points kept");

// d1ad538b's real capture (2026-11-03): shot from off the BC corner, BOTH
// house tops land right of the taps. Top A (x 0.535) is the far side wall's
// top, hidden behind wall C, and joining it dipped the clip line. Only the
// outer one (Top C) extends the chain.
{
  const pts = [[0.5346, 0.4424], [0.8320, 0.4237], [0.8356, 0.5946], [0.5368, 0.5885], [0.4026, 0.6818], [0.1061, 0.6307]];
  const ab = [0.0961, 0.4347], bc = [0.3936, 0.3827];
  const { chain, roofPts } = threeWallTrace([pts[0], ab, bc, pts[1]], pts);
  assert.deepStrictEqual(roofPts, [bc, ab]);
  assert.deepStrictEqual(chain, [ab, bc, pts[1]], "the hidden Top A is not in the clip line");
}
// A gable corner with TWO taps stacked over the flag (e1fd1d7e, 2026-12-15):
// the eave corner and the rake rising from it. The corner is the LOWER one;
// the rake tap is neither the corner nor a house top. Taking the nearer-in-x
// rake tap drooped wall C under the eave.
{
  const pts = [[0.4913, 0.4146], [0.8158, 0.3618], [0.8131, 0.6823], [0.4881, 0.6143], [0.4419, 0.7634], [0.1424, 0.6693]];
  const eaveBC = [0.4468, 0.2294], rakeBC = [0.4457, 0.1867];
  const ab = [0.1521, 0.3524], abRake = [0.1521, 0.3198], peak = [0.2661, 0.1136];
  const { roofPts, houseTops } = threeWallTrace([pts[0], ab, abRake, peak, rakeBC, eaveBC, pts[1]], pts);
  assert.deepStrictEqual(roofPts, [eaveBC, ab], "each corner is its eave tap, not the rake above it");
  assert.deepStrictEqual(houseTops, [], "no rake tap is read as the roof at the house");
}
console.log("3-wall trace: a hidden house top on the same side is dropped (d1ad538b); a stacked gable corner takes its eave tap (e1fd1d7e)");
