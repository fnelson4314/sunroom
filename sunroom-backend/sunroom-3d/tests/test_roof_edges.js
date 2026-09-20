// The roof has THICKNESS, and the bars that give it are unlit and dark.
//   node tests/test_roof_edges.js
//
// Every roof slope in scene.html is a zero-thickness plane, so any camera that
// catches an edge sees a knife line — no depth at the eave, none at the rake,
// nothing at the ridge. That was most of "the roof is still completely flat"
// (user, 2026-09-17).
//
// THE DANGEROUS PART IS THE COLOUR, not the geometry. A board at the eave has
// been added and deleted here before: the studio's front fascia was removed
// over three rounds in 2026-07-21 because the warm rig washed it to a light tan
// strip a different colour from the frames below — proven by tinting it and
// watching exactly that strip light up. The bars survive that only by being
// MeshBasic at the shingle texture's own dark base, which renders at its own
// tone whatever the lights do. That is the same property that makes shingleMat
// draw the roof planes unlit, and it is what this file exists to hold.
//
// Measured on the composite when it landed, both studio frames:
//   AB  1403 px changed (0.23% of frame), 64% darker, mean 124.4 -> 112.6
//   BC  2369 px changed (0.39% of frame), 51% darker, mean 117.2 -> 114.4
//   biggest single brightening +67, nothing reaching the 200s the old strip hit
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const src = fs.readFileSync(path.resolve(__dirname, "..", "scene.html"), "utf8");

// ── The material is the safety argument ─────────────────────────────────────
const mat = src.slice(src.indexOf("function roofEdgeMat()"));
const matBody = mat.slice(0, mat.indexOf("\n      }"));
assert.ok(matBody.length > 40, "could not isolate roofEdgeMat");
assert.ok(
  /MeshBasicMaterial/.test(matBody),
  "roof edges must be UNLIT — a lit board is what washed to a tan strip in 2026-07-21",
);
const hex = matBody.match(/color:\s*(0x[0-9a-f]{6})/i);
assert.ok(hex, "roofEdgeMat must set an explicit colour");
const v = parseInt(hex[1], 16);
const [r, g, b] = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
// CLAUDE.md's measured tone curve: albedo above 0x80 compresses into the top 35
// points of the output range. A roof edge that starts above that is a light
// strip before the lights even touch it.
assert.ok(
  Math.max(r, g, b) < 0x80,
  `roof edge albedo ${hex[1]} is in the tone curve's shoulder — it will read light`,
);

// ── Tagged as an EDGE, never as a roof plane ────────────────────────────────
// The 3D viewer clones its ceiling from the roof PLANES. Tag a bar as isRoof
// and it gets cloned too, hanging a stray white stick across the room.
assert.ok(
  /userData\.isRoofEdge = true/.test(matBody),
  "roof edges must carry their own tag",
);
assert.ok(
  !/userData\.isRoof\b\s*=/.test(matBody),
  "a roof EDGE must not be tagged as a roof plane — the viewer clones ceilings from those",
);

// ── All three roof branches get edges ───────────────────────────────────────
// Each is a separate frame with its own axis conventions (the gable end faces
// the camera in one and runs sideways in the other; the studio is built
// canonically and rotated), so there is no shared call site to rely on.
const roof = src.slice(src.indexOf("function buildRoof("));
const body = roof.slice(0, roof.indexOf("// ── Patio cover:"));
assert.ok(body.length > 1000, "could not isolate buildRoof");
const bars = body.match(/edgeBar\(/g) || [];
assert.ok(
  bars.length >= 10,
  `expected edges on all three branches, found ${bars.length} edgeBar calls`,
);

// The gable branches both get a RIDGE. Without it the two slopes meet at a
// mathematical line and the apex reads as a crease rather than a cap.
const gableOnFront = body.slice(0, body.indexOf("} else if (roofStyle === \"gable\")"));
assert.ok(/ridge cap/i.test(gableOnFront), "the front-facing gable needs a ridge");

// The studio must NOT get a bar along its house-side high edge. The roof dies
// INTO the house there; the old rear tuck was removed for projecting over the
// bricks (2026-07-13) and a dark line in the same place reads as a gap.
const studio = body.slice(body.indexOf("// Studio shed roof:"));
assert.ok(
  !/edgeBar\(\[xL, wallH \+ slope, 0\], \[xR, wallH \+ slope, 0\]/.test(studio),
  "the studio must not draw a bar where the roof meets the house",
);
console.log("roof edges: unlit and dark, tagged as edges, on all three branches");

// ── Nothing stands PROUD of the roof ────────────────────────────────────────
// A member with a sloped top has WIDTH, and the roof falls away across it. Size
// it from its centreline and its downhill top corner ends up above the
// shingles, which renders as white framing poking through the roof.
//
// Worst at the gable's KING POST and PEAK CAP, which sit on the apex with the
// roof dropping on BOTH sides — they showed as a small white tee on the ridge
// (user, 2026-09-17, circled, after the rake boards were already fixed). The
// same shape of bug is in the studio wing's verticals, on a shed slope.
//
// The rule is one line in each place: take the roof height at the member's
// LOWER edge, not at its centre.
//
// Measured on a gable composite: 9 px changed, all inside a 4x5 px box at the
// apex, 89% of them darker — white members giving way to roof.
{
  const gable = src.slice(src.indexOf("function buildGable("));
  const gableBody = gable.slice(0, gable.indexOf("\n      function ", 10));

  assert.ok(
    /Math\.min\(slopeY\(m\.x - m\.w \/ 2\), slopeY\(m\.x \+ m\.w \/ 2\)\)/.test(gableBody),
    "gable mullions must be topped at their lower edge, not their centreline",
  );
  assert.ok(
    !/const topY = slopeY\(m\.x\);/.test(gableBody),
    "topping a mullion at slopeY(centre) puts its downhill corner through the roof",
  );
  // The peak cap is the widest thing on the apex, so it pokes the furthest.
  assert.ok(
    /capTop = slopeY\(peakX \+ capW \/ 2\)/.test(gableBody),
    "the peak cap must be topped at its outer edge",
  );
  assert.ok(
    !/peakX,\s*peakY - fw \* 0\.2,/.test(gableBody),
    "a peak cap topped at peakY stands above both slopes",
  );

  const wing = src.slice(src.indexOf("function buildWing("));
  const wingBody = wing.slice(0, wing.indexOf("\n      //"));
  assert.ok(
    /Math\.min\(slopeY\(mx - fw \* 1\.5\), slopeY\(mx \+ fw \* 1\.5\)\)/.test(wingBody),
    "wing verticals must be topped at their lower edge too",
  );
  assert.ok(
    !/const h = slopeY\(mx\) - baseY;/.test(wingBody),
    "the wing had the same centreline bug as the gable",
  );
}
console.log("roof: no member stands proud of the slope it meets");
