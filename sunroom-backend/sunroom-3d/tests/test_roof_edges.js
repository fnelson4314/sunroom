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
const bars = body.match(/(edgeBar|ridgeCap)\(/g) || [];
assert.ok(
  bars.length >= 10,
  `expected edges on all three branches, found ${bars.length} edgeBar calls`,
);

// The gable branches both get a RIDGE. Without it the two slopes meet at a
// mathematical line and the apex reads as a crease rather than a cap.
const gableOnFront = body.slice(0, body.indexOf("} else if (roofStyle === \"gable\")"));
assert.ok(/ridgeCap\(/.test(gableOnFront), "the front-facing gable needs a ridge");
const sideGable = body.slice(body.indexOf("} else if (roofStyle === \"gable\")"), body.indexOf("// Studio shed roof:"));
assert.ok(/ridgeCap\(/.test(sideGable), "the side gable needs a ridge");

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
  // The peak cap is GONE (2026-10-20): the rakes meet the king post flush
  // under the roof, and a cap there hung as a dark block at the apex.
  assert.ok(!/capW/.test(gableBody), "no peak cap on the gable apex");

  const wing = src.slice(src.indexOf("function buildWing("));
  const wingBody = wing.slice(0, wing.indexOf("\n      //"));
  assert.ok(
    /Math\.min\(slopeY\(mx - mw \/ 2\), slopeY\(mx \+ mw \/ 2\)\)/.test(wingBody),
    "wing verticals must be topped at their lower edge too",
  );
  assert.ok(
    !/const h = slopeY\(mx\) - baseY;/.test(wingBody),
    "the wing had the same centreline bug as the gable",
  );
}
console.log("roof: no member stands proud of the slope it meets");

// ── Posts by wall system (user, 2026-10-21) ────────────────────────────────
// 3-season the old band, all-season 1.25x and deeper, screen unchanged; every post the
// same width as the king; a post under a gable/wing mullion runs THROUGH the
// top rail so the king reads as one member from kneewall to peak.
{
  assert.ok(/POST_MULT = sysFwIn >= 6 \? 1\.25 : 1;/.test(src), "post scale per wall system");
  assert.ok(/const king = !GLASS_SYS && dx0 === kingDx;/.test(src), "4in/6in king is an ordinary post");
  // `|| openTop`: a screen room with the gable/wing rail removed runs EVERY post up.
  assert.ok(/aboveMx\.includes\(dx0\)( \|\| openTop)? \? unitH - wingDrop : unitH - fw/.test(src), "king post runs through the top rail");
  assert.ok(/const gKingW = GLASS_SYS \? unitPostW\(fw\)/.test(src), "gable king matches the wall post");
  console.log("posts: scaled per system, king continuous");
}
