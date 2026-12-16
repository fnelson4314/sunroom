/**
 * server.js
 * ---------
 * Headless 3D sunroom renderer service.
 *
 * POST /render
 * {
 *   photoBase64: string,       // house photo as base64 JPEG
 *   photoW: number,
 *   photoH: number,
 *   pts: [[x,y], ...],         // 5 normalized points from camera.tsx
 *   config: { ... },           // full sunroom config dict (same as Python tasks.py receives)
 *   wallData: string,          // JSON string of wall array
 *   roofStyle: string,
 *   wallSystem: string,
 *   wallColor: string,
 *   mountHeight: string,
 *   projectionDistance: string,
 * }
 *
 * Returns: JPEG bytes (Content-Type: image/jpeg)
 *
 * The server:
 *   1. Parses the config into wall/roof specs
 *   2. Samples the shingle colour from the top 15% of the photo
 *   3. Runs the PnP solver to get camera params
 *   4. Launches Puppeteer, loads scene.html, injects the payload
 *   5. Captures the canvas and returns it
 */

"use strict";

const express = require("express");
const puppeteer = require("puppeteer");
const path = require("path");
const fs = require("fs");
const {
  solveCameraAutoHeight,
  solveCameraAutoFit,
  solveCameraFlatAutoHeight,
  solveCameraThreeWallAutoFit,
  setDeckElevation,
  reprojectionError,
  heightAtPlaneZ,
  projectPoint,
} = require("./pnp");
const { plumbFor } = require("./photo_plumb");

const app = express();
const PORT = process.env.PORT || 3001;

app.use(express.json({ limit: "20mb" }));

// Keep the renderer ALIVE. Node 22 hard-crashes the whole process on an unhandled
// promise rejection (and on uncaught exceptions), which drops the in-flight
// connection — the client sees "connection forcibly closed" and falls back to the
// slower Python renderer. A dev render service should log and keep serving instead,
// so one bad render (or a browser hiccup) never kills the server.
process.on("unhandledRejection", (err) => {
  console.error("[server] unhandledRejection (ignored, staying up):", err);
});
process.on("uncaughtException", (err) => {
  console.error("[server] uncaughtException (ignored, staying up):", err);
});

// ─── Shingle colour sampler (JS port of Python version) ───────────────────────

function sampleShingleColour(photoBase64) {
  // We'll do this in Puppeteer via canvas pixel sampling
  // Return null here — sampling is done inside the browser context
  // (access to ImageData API is easier there)
  return null;
}

// ─── Config parser (mirrors sunroom_renderer.py parse_config) ─────────────────

function parseConfig(body) {
  const {
    wallData = "[]",
    wallSystem = "4_inch",
    wallColor = "white",
    roofStyle = "studio",
    mountHeight = "",
    projectionDistance = "",
  } = body;

  const frameW = { "2_inch": 2, "4_inch": 4, "6_inch": 6 }[wallSystem] ?? 4;

  function toInches(val) {
    const v = parseFloat(val) || 0;
    return v > 0 && v <= 30 ? v * 12 : v;
  }

  // EXACT inches, no unit guessing. The app now sends widthIn/heightIn (the raw
  // entered inches) alongside the CEILED widthFt/heightFt it uses for pricing and
  // the prompt text. Geometry must use the exact value: ceiled feet inflate the
  // drawn box (and the PnP solve box) by up to 11" per dimension.
  // NOTE: do NOT route these through toInches() — its "<=30 means feet" heuristic
  // would turn a genuine 24-inch wall into 288 inches.
  function exactInches(val) {
    const v = parseFloat(val);
    return Number.isFinite(v) && v > 0 ? v : 0;
  }

  let rawWalls = [];
  try {
    rawWalls = JSON.parse(wallData);
  } catch {}

  const walls = rawWalls.map((rw) => {
    // Prefer exact inches; fall back to the ceiled feet for older payloads.
    const widthIn = exactInches(rw.widthIn) || toInches(rw.widthFt ?? "0");
    const heightIn = exactInches(rw.heightIn) || toInches(rw.heightFt ?? "0");
    const panelTypes = rw.panelTypes ?? ["fixed_glass"];
    const unitMaterials = rw.unitMaterials ?? [];
    const unitWidthsRaw = rw.unitWidths ?? [];
    const unitTransomH = rw.unitTransomHeights ?? [];
    const unitKneewallH = rw.unitKneewallHeights ?? [];
    const unitDoorStyles = rw.unitDoorStyles ?? [];
    // Which SIDE the operable panel sits on. The app resolves travel -> side
    // (operableSideFor) and sends the side, so this file never owns a second
    // copy of that inversion. Absent = every wall saved before 2026-09-19, and
    // "left" is what every one of those was drawn with.
    const unitSlideSides = rw.unitSlideSides ?? [];
    // A hinged door's HARDWARE side as seen from outside (app 2026-10-20).
    // Absent = "right", where the 2D drawing always put it.
    const unitHandleSides = rw.unitHandleSides ?? [];
    const n = panelTypes.length;
    // The rep's typed FRAME widths, inches, [left end, between..., right
    // end]. Only kept when one is non-zero and the length fits, so every
    // other wall renders exactly as before (see unitLayoutFt in scene.html).
    const framesRaw = Array.isArray(rw.frameWidths)
      ? rw.frameWidths.map((v) => Math.max(0, parseFloat(v) || 0))
      : [];
    const frames =
      framesRaw.length === n + 1 && framesRaw.some((v) => v > 0)
        ? framesRaw
        : null;
    const unitSpace = Math.max(
      1,
      widthIn - (frames ? frames.reduce((a, b) => a + b, 0) : 0),
    );

    let unitWidths;
    if (unitWidthsRaw.length === n) {
      const parsed = unitWidthsRaw.map(Number).filter((v) => !isNaN(v));
      unitWidths =
        parsed.length === n && parsed.reduce((a, b) => a + b, 0) > 0
          ? parsed
          : Array(n).fill(unitSpace / n);
    } else {
      unitWidths = Array(n).fill(unitSpace / n);
    }
    // Units fill what the frames leave, whatever they were typed to.
    if (frames) {
      const sum = unitWidths.reduce((a, b) => a + b, 0) || 1;
      unitWidths = unitWidths.map((w) => (w * unitSpace) / sum);
    }

    const units = panelTypes.map((pt, i) => ({
      panel_type: pt,
      width_in: unitWidths[i],
      door_style: unitDoorStyles[i] ?? "sliding",
      slide_side: unitSlideSides[i] === "right" ? "right" : "left",
      handle_side: unitHandleSides[i] === "left" ? "left" : "right",
      transom_mat: (unitMaterials[i] ?? {}).transom ?? "glass",
      kneewall_mat: (unitMaterials[i] ?? {}).kneewall ?? "glass",
      // Structure-wide solid style per feature (panel/vinyl/hardieboard).
      transom_solid_style:
        (unitMaterials[i] ?? {}).transomSolidStyle ?? "panel",
      kneewall_solid_style:
        (unitMaterials[i] ?? {}).kneewallSolidStyle ?? "panel",
      transom_h_in: parseFloat(unitTransomH[i]) || 0,
      kneewall_h_in: parseFloat(unitKneewallH[i]) || 0,
    }));

    return {
      wall_id: rw.id ?? "B",
      width_in: widthIn,
      height_in: heightIn,
      frame_width_in: frameW,
      frame_widths_in: frames,
      units,
      split_transom: rw.splitTransom ?? false,
      split_kneewall: rw.splitKneewall ?? false,
      gable_glass: rw.gableGlass ?? null,
      // Screen rooms: inches of transom eaten off the TOP of this wall and drawn
      // as the flat base of its gable/wing shape (0 = plain triangle).
      gable_flat_in: parseFloat(rw.gableFlatIn) || 0,
    };
  });
  // ROOF ONLY — an attached patio cover: a ledger on the house, posts at the two
  // outer corners, and no walls at all.
  //
  // Its FOOTPRINT is the same rectangle projecting from a flat run of house wall
  // that a 3-wall room has, and it is captured with the same six points, so it
  // gets the same solver. Rather than teach the rest of this file a second
  // geometry path, synthesize the three wall specs it would have had: every
  // downstream consumer — the 3-wall dims, the footprint auto-fit rescale,
  // scene.html's bSpec/cSpec/dSpec slots — then works with no special case, and
  // roof-only inherits the auto-fit for free.
  //
  // They carry NO units, so nothing draws them. scene.html reads `roofOnly` and
  // puts posts and a ledger there instead. (Without this the walls array is
  // empty, every slot resolves to undefined, and the roof was drawn at the
  // hardcoded 18x10ft fallback.)
  const roofOnly = body.roofOnly === true;
  let roofOnlyPostFt = 0;
  if (roofOnly) {
    const ro = (v, fallback) => {
      const n = parseFloat(v);
      return isFinite(n) && n > 0 ? n : fallback;
    };
    const frontIn = ro(body.roofOnlyWidthIn, 168); // along the house
    const depthIn = ro(body.roofOnlyDepthIn, 144); // how far it projects
    const postIn = ro(body.roofOnlyWallHeightIn, 96); // ground -> front eave
    // The spec height is the LEDGER, not the posts. What the rep clicks at the
    // house is where the roof meets it — the HIGH end of the slope, i.e. the
    // mount height — and the synthesized height is the vertical reference the
    // PnP solve puts those clicks at. Handing it the post height instead told
    // the solver a 7ft ledger was 6ft: it fitted the ledger anyway, the scene
    // then treated that as the eave, and the posts came out as tall as the
    // ledger with the roof overshooting the clicked line by the rise on top —
    // every vertical ~17% oversized on a 7ft mount over 6ft posts.
    //
    // Falls back to the posts when the mount is missing or below them, so a
    // half-filled config can never produce a negative rise.
    const mountIn = (parseFloat(mountHeight) || 0) * 12;
    const ledgerIn = mountIn > postIn ? mountIn : postIn;
    roofOnlyPostFt = postIn / 12;
    walls.length = 0;
    walls.push(
      {
        wall_id: "A",
        width_in: depthIn,
        height_in: ledgerIn,
        frame_width_in: frameW,
        units: [],
        gable_glass: null,
        gable_flat_in: 0,
      },
      {
        wall_id: "B",
        width_in: frontIn,
        height_in: ledgerIn,
        frame_width_in: frameW,
        units: [],
        gable_glass: null,
        gable_flat_in: 0,
      },
      {
        wall_id: "C",
        width_in: depthIn,
        height_in: ledgerIn,
        frame_width_in: frameW,
        units: [],
        gable_glass: null,
        gable_flat_in: 0,
      },
    );
    console.log(
      `[server] roof only: ${frontIn}in along the house x ${depthIn}in out, ` +
        `posts ${postIn}in, ledger ${ledgerIn}in (the clicked height), ` +
        `roof=${body.roofOnlyRoof || "studio"}`,
    );
  }

  // Log the received combo verbatim — "MISSING" means the app didn't send it
  // (stale frontend bundle / old Celery) and the renderer will infer a pair.
  console.log(
    "[server] walls:",
    walls.map((w) => `${w.wall_id}:${w.width_in}in`),
    "wallCombo:",
    body.wallCombo || "MISSING (will infer)",
  );

  const bWall = walls.find((w) => w.wall_id === "B") ?? walls[0];
  const sideWall = walls.find((w) => ["A", "C"].includes(w.wall_id));
  const projDist = (parseFloat(projectionDistance) || 0) * 12;

  const roof = {
    style: roofStyle,
    width_in: bWall?.width_in ?? 0,
    depth_in: sideWall?.width_in ?? projDist,
    wall_height_in: bWall?.height_in ?? 0,
    mount_height_in: (parseFloat(mountHeight) || 0) * 12,
  };

  return {
    walls,
    roof,
    frameColour: wallColor,
    wallSystem,
    roofOnly,
    roofOnlyPostFt,
  };
}

// ─── PnP dimensions extractor ─────────────────────────────────────────────────

// Which of the drawn walls the camera can actually SEE.
//
// A prompt may only describe what is in the composite. The door clause is the
// acute case: it is the highest-emphasis sentence in the gpt instruction
// ("Pay very close attention to the door... exactly as drawn in the
// composite"), so asserting a door that has ZERO pixels is not a risk of a
// hallucination, it is an instruction to produce one. Measured on session
// eaf356c5 (2026-09-03): a 3-wall room with its only door on wall C, camera
// solved at x=-6.37 with wall C at x=12.00 — facing away and occluded by A and
// B. Eight generations in a row painted a door onto a wall that has none. The
// determinism is the tell: the model was not guessing, it was obeying.
//
// The room is a rectangle, so a back-facing side wall is always fully hidden
// behind the other two and a plain normal test is exact — no occlusion pass
// needed. Slot geometry mirrors scene.html's:
//   side  wall  x = 0          outward -x    seen from camera.x < 0
//   front wall  z = wallW_B    outward +z    seen from camera.z > wallW_B
//   far   wall  x = wallW_C    outward +x    seen from camera.x > wallW_C
// and which WALL ID sits in each slot is the same mapping scene.html's
// bSpec/cSpec/dSpec pick uses. Getting that mapping wrong would describe the
// wrong wall rather than none, which is worse, so the two must stay in step.
function visibleWalls(combo, dims, camParams) {
  const p = camParams && camParams.position;
  if (!p) return null; // no camera solved — say nothing rather than guess
  const seesSide = p.x < 0;
  const seesFront = p.z > dims.wallW_B;
  const seesFar = p.x > dims.wallW_C;
  const out = [];
  if (combo === "B") return ["B"]; // one flat wall, drawn facing the camera
  if (combo === "ABC") {
    if (seesSide) out.push("A");
    if (seesFront) out.push("B");
    if (seesFar) out.push("C");
  } else if (combo === "AB") {
    if (seesSide) out.push("A");
    if (seesFront) out.push("B");
  } else {
    if (seesSide) out.push("B");
    if (seesFront) out.push("C");
  }
  return out;
}

// Is any of the roof's TOP surface actually turned towards the camera?
//
// Session 819de3bc is why this exists. A screened porch up on a raised deck:
// the eave sits ~15ft up and the camera stands on the lawn, so the composite
// showed the roof exactly as it should -- edge on, a thin fascia line, no roof
// surface at all. The instruction still ended with its highest-emphasis
// sentence, "Make sure that the sunroom roof is done with shingles matching
// the house." You cannot shingle a line, so the model manufactured a surface to
// shingle: a full hipped roof rising into what the composite drew as sky, and
// it ate the solid wing next to it to make room. Same failure as the door
// clause on a back-facing wall (eaf356c5, 8 for 8) -- naming something with no
// pixels is not a risk of a hallucination, it is an instruction to produce one.
//
// The test is which SIDE of the roof's plane the camera is on, not whether the
// eave is above eye level. A studio slopes down towards the viewer, so for an
// ordinary ground-level shot the plane extrapolates below the camera and the
// roof IS visible -- which is why normal renders show one and must keep saying
// so. Raise the structure onto a deck and the same plane passes overhead.
//
// Returns null when it cannot tell (no camera solved, or an older scene.html
// that reports no rise), and the prompt FAILS OPEN on null: describing a roof
// that is there beats dropping one that is.
function roofVisible(roofStyle, dims, camParams, roofRise, roofDrawn) {
  if (roofDrawn === false) return false; // under-existing / nook: none drawn
  const p = camParams && camParams.position;
  if (!p || typeof p.y !== "number") return null;
  const rise = Number(roofRise);
  if (!isFinite(rise) || rise <= 0) return null;
  const { wallW_B, wallW_C, wallH } = dims;

  // A plane through P0 with outward (upward) normal n is turned towards the
  // camera when the camera is on the normal's side of it.
  const faces = (n, P0) =>
    n[0] * (p.x - P0[0]) + n[1] * (p.y - P0[1]) + n[2] * (p.z - P0[2]) > 0;

  // Gable: which way the ridge runs is scene.html's decision (gableOnFront =
  // cSpec.wall_id === "B") and it is not known here, so BOTH orientations are
  // tested and any slope facing the camera counts. That deliberately
  // over-reports, which is the same direction as the null case: keeping the
  // sentence on a roof that is only just in view is cheap, dropping it on one
  // in plain sight is not. It still answers the case this exists for, because a
  // camera below the whole structure is below all four slopes at once.
  if (roofStyle === "gable") {
    const halfC = wallW_C / 2,
      halfB = wallW_B / 2;
    return (
      faces([-rise, halfC, 0], [0, wallH, 0]) ||
      faces([rise, halfC, 0], [wallW_C, wallH, 0]) ||
      faces([0, halfB, rise], [0, wallH, wallW_B]) ||
      faces([0, halfB, -rise], [0, wallH, 0])
    );
  }
  // Studio: one plane, high at the house (z=0), falling to wallH at the front
  // (z=wallW_B). Normal points up and towards the front.
  return faces([0, wallW_B, rise], [0, wallH, wallW_B]);
}

// Where each visible door sits ACROSS THE PICTURE, 0 = the structure's leftmost
// drawn edge, 1 = its rightmost.
//
// The gpt instruction states known values and never asks the model to perceive
// one. Which unit is the door is a known value, and until now it was the one
// the instruction left out: it said a door exists and what style it is, never
// where. That is free while the door is the obvious unit, and it is not free
// otherwise.
//
// Session 2e71aae7 is the case that forced it. Front wall 23ft in four 69in
// bays, the door in bay 1, camera at x=36.3 off the RIGHT end. Projected into a
// 1280px composite the four bays come out 59, 78, 108 and 159px — the door is
// the farthest and narrowest thing in the frame, 4.6% of the image width, while
// GPT_DOOR_PHRASES called it "a WIDE sliding glass patio door". Every bay on
// that wall is the same 69in, so "wide" carries nothing from the config and,
// measured against the picture, points straight at bay 4. The render duly put
// the door mid-wall.
//
// Projected rather than reasoned from world coordinates. The front wall's world
// +x happens to be image-right for any camera out in the yard, but the side
// walls have no such invariant and inventing a second one is how the mirrored
// -wall bugs kept happening. The camera is right here; use it.
/**
 * EXISTING BAYS SIT ON THE TRACE (user, 2026-09-29). The rep types every unit
 * width -- those stay the price and the configuration -- but the stone he
 * traced is where the gap has to be DRAWN, or the photo pasted back inside the
 * trace covers the neighbouring units' posts and the glass runs straight into
 * the stone with no frame (measured on 50ed8f3e: the trace sat over both jamb
 * posts of a 36/60/36 wall).
 *
 * For each wall with an `existing` unit, every traced polygon is back-projected
 * through the solved camera onto THAT WALL'S PLANE, which gives its extent
 * along the wall exactly as the picture sees it -- the frames are drawn in that
 * plane, so that is the extent they must stay clear of. The existing unit is
 * then redrawn to span the trace plus one frame width each side (the jamb posts
 * straddle the divider), and the units between two anchors -- or between an
 * anchor and the wall's end -- are rescaled to fill what is left, keeping the
 * proportions the rep typed. DRAWING ONLY: nothing here reaches the price.
 *
 * Fails soft, per wall: no match, a trace behind the camera, or a gap that
 * would leave a neighbour narrower than a foot -> that wall is left exactly as
 * configured. Mutates `walls`; returns the ids it moved, for the log.
 */
function snapExistingToKeep(
  walls,
  combo,
  dims,
  camParams,
  keep,
  photoW,
  photoH,
) {
  const moved = [];
  const p = camParams && camParams.position;
  if (
    !p ||
    !camParams.target ||
    !camParams.up ||
    !Array.isArray(keep) ||
    !keep.length
  )
    return moved;
  const eye = [p.x, p.y, p.z];
  const c = [camParams.target.x, camParams.target.y, camParams.target.z];
  const up = [camParams.up.x, camParams.up.y, camParams.up.z];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const nrm = (v) => {
    const n = Math.hypot(v[0], v[1], v[2]);
    return n < 1e-9 ? [1, 0, 0] : [v[0] / n, v[1] / n, v[2] / n];
  };
  const crs = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  // The same look-at rebuild doorSpots uses, inverted: pixel -> world ray.
  const zc = nrm(sub(eye, c));
  const xc = nrm(crs(up, zc));
  const yc = crs(zc, xc);
  const t = Math.tan((camParams.fovY * Math.PI) / 180 / 2);
  const aspect = photoW / photoH;
  const ray = ([nx, ny]) => {
    const cx = (nx * 2 - 1) * t * aspect,
      cy = (1 - ny * 2) * t;
    return [0, 1, 2].map((k) => xc[k] * cx + yc[k] * cy - zc[k]);
  };
  // Slot -> the wall's plane (axis + value) and which world axis runs along it.
  const slots =
    combo === "ABC"
      ? { A: "side", B: "front", C: "far" }
      : combo === "AB"
        ? { A: "side", B: "front" }
        : combo === "B"
          ? { B: "front" }
          : { B: "side", C: "front" };
  // `from`: where the wall's local 0 is along its run. A side wall stops
  // short of the house by its jog.
  const plane = {
    side: { axis: 0, at: 0, along: 2, from: (dims.jogAr || 0) * dims.wallW_B },
    far: {
      axis: 0,
      at: dims.wallW_C,
      along: 2,
      from: (dims.jogCr || 0) * dims.wallW_B,
    },
    front: { axis: 2, at: dims.wallW_B, along: 0, from: 0 },
  };

  for (const wall of walls || []) {
    const pl = plane[slots[wall.wall_id]];
    const units = wall.units || [];
    if (!pl || !units.some((u) => u.panel_type === "existing")) continue;
    // A wall with typed frames is drawn exactly as typed: the rep measured
    // it, and redistributing units around a trace would move his frames.
    if (wall.frame_widths_in) continue;
    const fwIn = wall.frame_width_in || 0;
    // Each trace's extent along this wall, in inches from the wall's local 0.
    const spans = [];
    for (const poly of keep) {
      let lo = Infinity,
        hi = -Infinity;
      for (const v of poly) {
        const d = ray(v);
        if (Math.abs(d[pl.axis]) < 1e-9) continue;
        const s = (pl.at - eye[pl.axis]) / d[pl.axis];
        if (!(s > 0)) continue;
        const a = (eye[pl.along] + s * d[pl.along] - pl.from) * 12;
        lo = Math.min(lo, a);
        hi = Math.max(hi, a);
      }
      if (isFinite(lo) && hi > lo && hi > 0 && lo < wall.width_in)
        spans.push([lo, hi]);
    }
    if (!spans.length) continue;
    // Units are laid from local x = 0, one after another (unitLayoutFt).
    const start = 0;
    const end = units.reduce((s, u) => s + (u.width_in || 0), 0);
    // Anchor each existing unit to the unclaimed trace nearest its configured
    // centre, in wall order.
    const anchors = [];
    let acc = start;
    const taken = new Set();
    units.forEach((u, i) => {
      const mid = acc + (u.width_in || 0) / 2;
      acc += u.width_in || 0;
      if (u.panel_type !== "existing") return;
      let best = -1;
      spans.forEach(([lo, hi], k) => {
        if (taken.has(k)) return;
        if (
          best < 0 ||
          Math.abs((lo + hi) / 2 - mid) <
            Math.abs((spans[best][0] + spans[best][1]) / 2 - mid)
        )
          best = k;
      });
      if (best < 0) return;
      taken.add(best);
      anchors.push({ i, x0: spans[best][0] - fwIn, x1: spans[best][1] + fwIn });
    });
    // Fill between anchors. Anything that does not fit leaves the wall alone.
    const out = units.map((u) => u.width_in || 0);
    let cursor = start,
      from = 0,
      ok = anchors.length > 0;
    for (const seg of [...anchors, { i: units.length, x0: end, x1: end }]) {
      const between = units.slice(from, seg.i);
      const room = seg.x0 - cursor;
      const typed = between.reduce((s, u) => s + (u.width_in || 0), 0);
      if (between.length) {
        if (room < 12 * between.length || typed <= 0) {
          ok = false;
          break;
        }
        between.forEach(
          (u, k) => (out[from + k] = ((u.width_in || 0) / typed) * room),
        );
      } else if (Math.abs(room) > 0.5) {
        // Nothing between the previous edge and this anchor -- an existing bay
        // at either END of the wall: stretch the bay to the end rather than
        // leave a hole in the wall.
        if (seg.i < units.length) seg.x0 = cursor;
        else if (from > 0) out[from - 1] += room;
      }
      if (seg.i < units.length) {
        if (seg.x1 - seg.x0 <= 0 || seg.x0 < cursor - 0.5) {
          ok = false;
          break;
        }
        out[seg.i] = seg.x1 - seg.x0;
      }
      cursor = seg.x1;
      from = seg.i + 1;
    }
    if (!ok) continue;
    units.forEach((u, k) => (u.width_in = out[k]));
    moved.push(wall.wall_id);
  }
  return moved;
}

function doorSpots(walls, combo, dims, camParams, visible, photoW, photoH) {
  const p = camParams && camParams.position;
  if (!p || !camParams.target || !camParams.up || !Array.isArray(visible))
    return [];
  const eye = [p.x, p.y, p.z];
  const c = [camParams.target.x, camParams.target.y, camParams.target.z];
  const up = [camParams.up.x, camParams.up.y, camParams.up.z];
  // Same look-at rebuild reprojectionError() uses, so this projects with the
  // exact camera the scene was drawn with.
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const nrm = (v) => {
    const n = Math.hypot(v[0], v[1], v[2]);
    return n < 1e-9 ? [1, 0, 0] : [v[0] / n, v[1] / n, v[2] / n];
  };
  const crs = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const zc = nrm(sub(eye, c));
  const xc = nrm(crs(up, zc));
  const yc = crs(zc, xc);
  const Rc = [
    [xc[0], yc[0], zc[0]],
    [xc[1], yc[1], zc[1]],
    [xc[2], yc[2], zc[2]],
  ];
  const px = (x, y, z) =>
    projectPoint(eye, Rc, camParams.fovY, photoW / photoH, photoW, photoH, [
      x,
      y,
      z,
    ])[0];

  // Which wall id sits in which slot — the same mapping visibleWalls() and
  // scene.html's bSpec/cSpec/dSpec pick use. side = x 0, front = z wallW_B,
  // far = x wallW_C.
  const slots =
    combo === "ABC"
      ? { A: "side", B: "front", C: "far" }
      : combo === "AB"
        ? { A: "side", B: "front" }
        : combo === "B"
          ? { B: "front" }
          : { B: "side", C: "front" };
  const h = camParams.solvedHeight || dims.wallH || 8;
  // A point at distance `t` along a wall, in world coords.
  // A side wall runs from its jog (house end) to the front.
  const sideZ = (jr, t) => dims.wallW_B * ((jr || 0) + (1 - (jr || 0)) * t);
  const along = (slot, t) =>
    slot === "front"
      ? [dims.wallW_C * t, h / 2, dims.wallW_B]
      : slot === "side"
        ? [0, h / 2, sideZ(dims.jogAr, t)]
        : [dims.wallW_C, h / 2, sideZ(dims.jogCr, t)];

  // The structure's horizontal extent in the picture, over the VISIBLE walls
  // only — a hidden wall must not stretch the frame the door is measured in.
  let lo = Infinity,
    hi = -Infinity;
  for (const id of visible) {
    const slot = slots[id];
    if (!slot) continue;
    for (const t of [0, 1]) {
      const u = px(...along(slot, t));
      if (!isFinite(u)) continue;
      lo = Math.min(lo, u);
      hi = Math.max(hi, u);
    }
  }
  if (!isFinite(lo) || hi - lo < 1) return [];

  // EVERY visible bay, projected and sorted left to right, so a door can be
  // named by its ORDINAL and not only by a region of the picture.
  //
  // Session 2e71aae7 is why. Four identical 69in bays with the door in bay 1,
  // camera off the far right end. The instruction said "at the far left end of
  // the sunroom" and the render put the door in bay 2 -- which satisfies that
  // phrase. A region cannot separate bay 1 from bay 2; an index can. It matters
  // most in exactly this layout, because the model's own prior wants a door at
  // least as wide as a window and perspective makes bay 1 the NARROWEST thing
  // in the frame, so "near the left, and wide enough to be a door" lands on
  // bay 2 every time.
  //
  // Sorted by PROJECTED x, never by unit order: which end of a wall is
  // image-left depends on where the camera stands, and the side walls have no
  // invariant there (see the mirrored-wall note in CLAUDE.md).
  const bays = [];
  for (const w of walls) {
    const slot = slots[w.wall_id];
    if (!slot || !visible.includes(w.wall_id)) continue;
    const units = w.units || [];
    // Typed frames sit between the units, so they move every bay along.
    const gaps = w.frame_widths_in || [];
    const total =
      units.reduce((s, u) => s + (u.width_in || 0), 0) +
        gaps.reduce((s, g) => s + g, 0) || 1;
    let acc = gaps[0] || 0;
    for (const [ui, u] of units.entries()) {
      const wIn = u.width_in || 0;
      const t0 = acc / total,
        mid = (acc + wIn / 2) / total,
        t1 = (acc + wIn) / total;
      acc += wIn + (gaps[ui + 1] || 0);
      // An EXISTING bay is the customer's stone column, not a panel: counting
      // it would put a bay in the instruction's grid that nothing drew.
      if (u.panel_type === "existing") continue;
      const uPx = px(...along(slot, mid));
      // Project both EDGES too, so each bay has a drawn WIDTH in pixels and not
      // just a position. That width is the thing the model overrides.
      const e0 = px(...along(slot, t0)),
        e1 = px(...along(slot, t1));
      if (!isFinite(uPx)) continue;
      bays.push({
        wall: w.wall_id,
        panel: String(u.panel_type || ""),
        uPx,
        wPx: isFinite(e0) && isFinite(e1) ? Math.abs(e1 - e0) : null,
      });
    }
  }
  bays.sort((a, b) => a.uPx - b.uPx);

  // The bays grouped into RUNS in image order -- [{wall:"B",count:4},
  // {wall:"C",count:2}] -- which is the grid itself, stated as counts either
  // side of the outside corner.
  //
  // Needed because the model does not re-use the composite's grid, it rebuilds
  // one. After the ordinal landed the door in the right bay it then drew that
  // door about TWO bays wide, absorbing its neighbour, and started the kneewall
  // a bay late. Bay count and door position both survived that; only the widths
  // moved, so nothing about the door alone could constrain it. Counts on each
  // side of the corner can: a double-width door leaves 3 bays where the
  // instruction says 4.
  //
  // The corner is used rather than a wall NAME on purpose. The visible walls
  // partition the picture and meet at exactly one corner, so "left of the
  // corner" is a feature the model can see, while "the front wall" is a noun it
  // has to map onto the image -- and every time this project has done that, it
  // drew one.
  const runs = [];
  for (const b of bays) {
    const last = runs[runs.length - 1];
    if (last && last.wall === b.wall) last.count += 1;
    else runs.push({ wall: b.wall, count: 1 });
  }

  // Widths across every visible bay, for the narrowest-bay claim below.
  const widths = bays.map((b) => b.wPx).filter((v) => v && isFinite(v));
  const minW = widths.length ? Math.min(...widths) : null;
  const maxW = widths.length ? Math.max(...widths) : null;
  // Which panel type owns the minimum, so a door only claims "narrowest" when
  // it genuinely is -- a tie with a window is not a distinguishing fact.
  const atMin = bays.filter((b) => b.wPx === minW);
  const narrowestPanel = atMin.length === 1 ? atMin[0].panel : null;

  const out = [];
  bays.forEach((b, i) => {
    if (!b.panel.includes("door")) return;
    out.push({
      wall: b.wall,
      // 0 = leftmost drawn edge of the structure, 1 = rightmost.
      t: Math.max(0, Math.min(1, (b.uPx - lo) / (hi - lo))),
      // 1-based position among ALL visible bays, counting from image-left, and
      // how many there are. The prompt turns these into "the leftmost of the 6
      // panel bays" -- a claim the model can check against its own output.
      index: i + 1,
      bays: bays.length,
      // Is this door the NARROWEST bay on screen, and by how much?
      //
      // The measurement that forced this (2e71aae7, 2026-09-08): the composite
      // drew four bays at 58, 74, 102 and 140px and the model reproduced the
      // WINDOWS at 51, 56, 71 and 96 -- it honoured the perspective gradient
      // perfectly. Then it drew the door at 137px, essentially the width of the
      // widest bay, and swallowed its neighbour to find the room.
      //
      // So it never failed to SEE the boundary. It overrode the door's drawn
      // width with a prior about how wide a patio door ought to be, and three
      // rounds of position, floor contrast and bay counting said nothing about
      // width at all. This is the fact that contradicts the prior, and it is
      // only ever stated when the geometry actually says so.
      narrowest:
        narrowestPanel !== null && b.panel === narrowestPanel && b.wPx === minW,
      widthRatio: b.wPx && maxW ? Math.round((b.wPx / maxW) * 100) / 100 : null,
      // On the SPOT, not on the array. A property hung off an array is dropped
      // by JSON.stringify, so it would have reached the backend as undefined
      // and the clause would have silently degraded to the old wording -- the
      // same way doorSpots itself was dropped when the response hand-listed
      // its fields.
      runs: runs.map((r) => r.count),
    });
  });
  return out;
}

function getPnPDims(spec, combo) {
  // Wall dims for a GIVEN combo. AB → side wall A + front wall B; BC → side B +
  // front C. sideWall sits at X=0 (its width is the depth, wallW_B); frontWall
  // faces the camera (wallW_C).
  const w = spec.walls;
  const pick = (id, idx) => w.find((x) => x.wall_id === id) || w[idx];
  const sideWall = combo === "AB" ? pick("A", 0) : pick("B", 0);
  const frontWall = combo === "AB" ? pick("B", 1) : pick("C", 1);
  return {
    wallW_B: (sideWall?.width_in || 216) / 12,
    wallW_C: (frontWall?.width_in || 120) / 12,
    wallH: (sideWall?.height_in || 96) / 12,
  };
}

// Resolve WHICH two walls the camera saw + the camera pose, in one step.
//   1. Explicit combo from the app → trust it, solve once.
//   2. No combo but the wall set implies it (A without C → AB; no A → BC) →
//      solve once.
//   3. Ambiguous (a 3-wall room, A+B+C all present, combo lost — e.g. stale
//      frontend bundle or an old draft) → GEOMETRIC AUTO-DETECT: solve the
//      camera under BOTH mappings and keep whichever reprojects the captured
//      5 points better. The wrong mapping fits visibly worse (e.g. 30px vs
//      18px on a real capture), so the photo itself tells us the answer.
function resolvePose(spec, wallCombo, pts, photoW, photoH) {
  const ids = new Set(spec.walls.map((x) => x.wall_id));
  let combo = wallCombo === "AB" || wallCombo === "BC" ? wallCombo : null;
  let how = "explicit";
  if (!combo) {
    if (ids.has("A") && !ids.has("C")) {
      combo = "AB";
      how = "implied by wall set";
    } else if (!ids.has("A")) {
      combo = "BC";
      how = "implied by wall set";
    }
  }
  if (!combo) {
    // Ambiguous — try both mappings (configured dims), keep the better fit.
    const camAB = solveCameraAutoHeight(
      pts,
      getPnPDims(spec, "AB"),
      photoW,
      photoH,
    );
    const camBC = solveCameraAutoHeight(
      pts,
      getPnPDims(spec, "BC"),
      photoW,
      photoH,
    );
    const errAB = reprojectionError(camAB);
    const errBC = reprojectionError(camBC);
    combo = errAB < errBC ? "AB" : "BC";
    how = `auto-detected (fit AB=${errAB.toFixed(1)}px vs BC=${errBC.toFixed(1)}px)`;
  }
  // Final solve for the chosen combo, with footprint auto-fit: if the
  // CONFIGURED wall widths don't match the structure in the photo, no camera
  // can align the box — it warps/leans instead. Auto-fit sizes the DRAWN
  // footprint to the capture (pricing keeps the configured dims).
  const dims = getPnPDims(spec, combo);
  const camParams = solveCameraAutoFit(pts, dims, photoW, photoH);
  if (camParams.fittedDims) {
    dims.wallW_B = camParams.fittedDims.wallW_B;
    dims.wallW_C = camParams.fittedDims.wallW_C;
  }
  console.log(`[render] combo=${combo} (${how})`);
  return { combo, dims, camParams };
}

// ─── Puppeteer pool (single instance, reused across requests) ─────────────────

let browser = null;

// Puppeteer changed the connection check: <=v21 used browser.isConnected()
// (a method), v22+ uses browser.connected (a getter). Support both.
function browserConnected(b) {
  if (!b) return false;
  if (typeof b.isConnected === "function") return b.isConnected();
  if (typeof b.connected === "boolean") return b.connected;
  return true; // can't tell — assume it's alive
}

// three.js, served from DISK instead of cdnjs (2026-09-22).
//
// scene.html loads r128 from cdnjs, and `setCacheEnabled(false)` below -- which
// exists so a scene.html edit always takes effect -- takes the CDN asset down
// with it. So every render re-fetched 589KB over the internet, from a container
// in a datacenter, before it could draw anything.
//
// INTERCEPTED rather than edited into scene.html, and that is the whole point:
// the same file is served to the 3D VIEWER's iframe through `GET /scene.html`,
// and that iframe is rendered by `srcDoc`, so it has no URL of its own and a
// relative path would resolve against the WEB APP's origin. Vercel's SPA
// rewrite answers any unknown path with index.html, so the viewer would load
// the web app's HTML as a script and die. Leaving the tag alone means the
// viewer is byte-for-byte untouched by this.
//
// FAILS OPEN: if the vendored file is missing the request goes to the network,
// which is exactly today's behaviour. Verified r128 by loading it and reading
// THREE.REVISION -- a different revision here would change every render.
const THREE_CDN_URL =
  "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
let THREE_LOCAL = null;
try {
  THREE_LOCAL = fs.readFileSync(path.resolve(__dirname, "vendor-three.min.js"));
  console.log(`[render] three.js served from disk (${THREE_LOCAL.length}b)`);
} catch (e) {
  console.warn(
    `[render] vendor-three.min.js missing (${e.code}) — falling back to the CDN`,
  );
}

async function getBrowser() {
  if (!browserConnected(browser)) {
    browser = await puppeteer.launch({
      headless: "new",
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-dev-shm-usage",
        // Software WebGL (no GPU) — works headless on any machine/Railway.
        // Newer Chrome deprecated --use-gl=swiftshader and now gates software
        // WebGL behind --enable-unsafe-swiftshader, routed through ANGLE.
        "--enable-webgl",
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
      ],
    });
  }
  return browser;
}

// ─── Core render function ─────────────────────────────────────────────────────

/**
 * The under-existing cut line, as a PLANE in world space. VIEWER ONLY.
 *
 * Under-existing walls are built deliberately TOO TALL and the excess is hidden
 * in 2D: applyUnderExisting paints the original photo back over everything above
 * the traced roofline. That is exact for the one camera it was solved for and
 * meaningless for any other, so the 3D viewer would show walls running up past a
 * roof that is not in the scene. The geometry is real; only the cut is missing.
 *
 * THE TRACE ALONE CANNOT GIVE IT. A single image of a line carries no depth --
 * every plane that misses the camera centre meets all those rays in exactly one
 * point each, and those points are always coplanar. Least squares over
 * back-projected vertices therefore fits anything you like, which is worse than
 * useless: it looks principled and is unconstrained.
 *
 * SO THE CUT IS LEVEL, AT THE HEIGHT THE WALLS WERE ACTUALLY BUILT TO. That is
 * `camParams.solvedHeight` in both of the two under-existing paths, by
 * construction, and it needs nothing re-derived:
 *
 *   no usable roof-edge clicks -> solvedHeight is the HEADER, scene.html sets
 *     UE_FILL and the walls carry a full extra storey above it. The cut at the
 *     header is what removes that.
 *   roof-edge clicks accepted  -> wallsToRoofEdge has already RAISED
 *     solvedHeight to the clicked roof edge and turned UE_FILL off, so the
 *     walls stop exactly there and the cut has nothing left to take.
 *
 * IT USED TO SLOPE, from the header at the house up to the roof edge at the
 * front, and that was wrong in the way the user could see (2026-09-19: "the top
 * walls go from taller at the B wall side to shorter going back along the A or
 * C walls"). On the roof-edge path the walls are level at the roof edge, so a
 * plane that drops back to the header cuts a WEDGE off each side wall, widening
 * all the way to the house.
 *
 * This is the same bug the 2D clip had, and it was reported by the same person
 * on 2026-09-02 ("top corner of wall C cut off, going diagonal up into the
 * existing roofline"). The fix there was the rule to reuse here: AN EAVE IS
 * LEVEL, so the roof edge above a house corner IS the drawn top corner, and the
 * clip's house-side endpoints are the drawn corner rather than the clicked
 * header. The 3D plane re-introduced the taper one dimension over.
 *
 * Reading solvedHeight also closes a hole the roofPts version had: it
 * re-derived the edge height from the clicks INDEPENDENTLY of whether
 * wallsToRoofEdge had accepted them, so a mis-click rejected as "not a roof"
 * (outside the h > solved && h < solved * 1.5 window) still tilted the cut up
 * to a height nothing was ever built to. One number, one decision.
 *
 * THE SIGN IS THE WHOLE BUG THIS ONCE HAD. THREE.Plane clips away the half-space
 * where the signed distance is NEGATIVE, so the plane must be written with the
 * ROOM on its positive side: normal pointing DOWN. Written the other way up it
 * keeps the sky and throws the room away, which is a viewer showing one thin
 * line where a sunroom should be (user, 2026-09-18). Probed against r128 rather
 * than recalled: a box spanning y 0..10 clipped by normal (0,1,0) constant -5
 * keeps its TOP half.
 *
 * A member CENTRED on the cut is half above it, and on the roof-edge path the
 * cut lands exactly on the wall tops -- so the slim eave beam and the units'
 * top rail are halved. That is not left showing: startViewer draws real head
 * members on the plane in the SAME section (dims.headT is the eave beam's own
 * fw * 0.6) and proud of the glass, so the top of the room reads as a header
 * beam rather than as a sliced rail. Fixing it by lowering one end of the cut
 * is what produced the taper above.
 */
function underExistingClipPlane(camParams, dims) {
  const cutH = camParams.solvedHeight || dims.wallH;
  if (!isFinite(cutH) || cutH <= 0) return null;
  // WINGS (user, 2026-10-19, session b19fc1b5). When the walls stop at the
  // header and the traced roof is HIGHER at the house, the side walls carry a
  // wing up to it, and a level cut at the header threw every wing away. Then
  // the cut follows the roof: houseRoofHeight at the house (z = 0) falling to
  // the header at the front (z = wallW_B). Only set by solveScene when the
  // walls were NOT raised to the roof edge, so the taper above cannot return:
  // on the raised path the walls ARE level at the roof edge and so is this.
  const hh = camParams.houseRoofHeight;
  const D = dims.wallW_B;
  if (isFinite(hh) && hh > cutH && D > 0) {
    const m = (cutH - hh) / D; // keep y <= hh + m z: room on the positive side
    const len = Math.hypot(1, m);
    return {
      normal: [0, -1 / len, m / len],
      constant: hh / len,
      level: false,
      cutFt: r1(cutH),
      houseFt: r1(hh),
    };
  }
  return { normal: [0, -1, 0], constant: cutH, level: true, cutFt: r1(cutH) };
}
const r1 = (n) => Math.round(n * 10) / 10;

/**
 * Everything the composite needs EXCEPT Chrome: parse the config, solve the
 * camera, auto-fit the footprint, rescale the wall specs, and build the
 * payload scene.html reads. Milliseconds, no browser.
 *
 * Split out of render3D on 2026-09-16 so the 3D VIEWER can have the identical
 * scene without paying for Puppeteer. Both callers go through this ONE
 * function, which is the only thing keeping the viewer and the composite
 * showing the same structure — a second solve would be a second answer to
 * "where is the camera and how big is the room".
 */
/**
 * A 3-wall under-existing capture's FREE roofline trace (user, 2026-10-17):
 * the same trace a 2-wall build takes, any number of taps along the eave, so a
 * studio wing or a gable over a side wall can be followed. Stored like the
 * 2-wall one, [Top A, ...taps, Top C].
 *
 * Two things the old two fixed taps gave that a trace has to be read for:
 *
 *  - The CLIP needs a left-to-right chain, and from the yard the house tops sit
 *    INSIDE the front corners in the photo (the side walls recede), so
 *    [Top A, ...taps, Top C] doubles back. The taps sorted by x are the line;
 *    a house top is kept only where it extends an END, the way upperSilhouette
 *    dropped a hidden one.
 *  - The FIT wants the front wall's two top corners (roofFit). They are the
 *    tap nearest in x to each ground flag (pts[4] = BC, pts[5] = AB), the same
 *    rule the 2-wall path uses to lift its corner top out of its trace. A
 *    corner with no tap near it is left out of the fit.
 */
// THE WALLS NEVER BUILD ABOVE THE TRACED ROOFLINE (2026-11-03, d1ad538b).
// The 2D clip follows the rep's trace; the 3D walls follow the camera. Off by a
// few px of fit error, a wall whose top lands ABOVE the line gets its own top
// rail and transom sliced by the clip (wall B there, 27px). This reads the
// line's height along the top of every visible wall (each sample's ray hit on
// that wall's own plane) and returns the lowest, so the caller can build
// everything under it; the gap above then shows the frame fill, not photo.
// Measured over all 31 under-existing sessions on that date (gap.js in
// replay_check): most within 4px, d1ad538b +27, 5d4f7c79 +26, 50ed8f3e +44.
function traceFloorHeight(cam, dims, combo, line, W, H) {
  if (!cam?.position || !Array.isArray(line) || line.length < 2) return null;
  const e = [cam.position.x, cam.position.y, cam.position.z];
  const tg = [cam.target.x, cam.target.y, cam.target.z];
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const un = (a) => { const n = Math.hypot(...a); return a.map((v) => v / n); };
  const f = un(sub(tg, e)), s = un(cr(f, [cam.up.x, cam.up.y, cam.up.z])), u = cr(s, f);
  const t = Math.tan((cam.fovY * Math.PI) / 360);
  const proj = (X) => {
    const d = sub(X, e), z = d[0] * f[0] + d[1] * f[1] + d[2] * f[2];
    if (z <= 0) return null;
    return [(((d[0] * s[0] + d[1] * s[1] + d[2] * s[2]) / z / (t * cam.aspect)) + 1) / 2,
      (1 - (d[0] * u[0] + d[1] * u[1] + d[2] * u[2]) / z / t) / 2];
  };
  // The ray through normalized (nx, ny), hit on the plane X[axis] = at.
  const hitY = (nx, ny, axis, at) => {
    const ax = (2 * nx - 1) * t * cam.aspect, ay = (1 - 2 * ny) * t;
    const dir = [0, 1, 2].map((i) => s[i] * ax + u[i] * ay + f[i]);
    if (Math.abs(dir[axis]) < 1e-9) return null;
    const k = (at - e[axis]) / dir[axis];
    return k > 0 ? e[1] + k * dir[1] : null;
  };
  const lineY = (x) => {
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      if (x >= a[0] && x <= b[0] && b[0] > a[0])
        return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
    }
    return null;
  };
  const h0 = cam.solvedHeight || dims.wallH, D = dims.wallW_B, Wd = dims.wallW_C;
  // Wall id -> its plane and top edge, the slots scene.html builds them in.
  const slot = {
    side: { axis: 0, at: 0, a: [0, (dims.jogAr || 0) * D], b: [0, D] },
    front: { axis: 2, at: D, a: [0, D], b: [Wd, D] },
    far: { axis: 0, at: Wd, a: [Wd, (dims.jogCr || 0) * D], b: [Wd, D] },
  };
  const bySlot = combo === "ABC" ? { A: "side", B: "front", C: "far" }
    : combo === "AB" ? { A: "side", B: "front" } : { B: "side", C: "front" };
  let low = null, overPx = 0;
  for (const id of visibleWalls(combo, dims, cam) || []) {
    const sl = slot[bySlot[id]];
    if (!sl) continue;
    for (let k = 0; k <= 24; k++) {
      const q = k / 24;
      const p = proj([sl.a[0] + (sl.b[0] - sl.a[0]) * q, h0, sl.a[1] + (sl.b[1] - sl.a[1]) * q]);
      if (!p) continue;
      const ly = lineY(p[0]);
      if (ly == null) continue;
      overPx = Math.max(overPx, (ly - p[1]) * H);
      const h = hitY(p[0], ly, sl.axis, sl.at);
      if (h != null && isFinite(h) && (low == null || h < low)) low = h;
    }
  }
  // overPx: how far the highest wall top stands ABOVE the line, in photo px.
  return low == null ? null : { low, overPx };
}

function threeWallTrace(roofline, pts) {
  const taps = roofline.slice(1, -1);
  const top0 = roofline[0];
  const top1 = roofline[roofline.length - 1];
  const chain = [...taps].sort((a, b) => a[0] - b[0]);
  // Shot from off a corner, BOTH house tops can land past the same end of
  // the taps: the inner one is the far side wall's top, hidden behind the
  // near side wall, and joining it made the clip dip (d1ad538b). Only the
  // outermost on each side extends the silhouette.
  const lo = chain[0][0], hi = chain[chain.length - 1][0];
  const left = [top0, top1].filter((t) => t[0] < lo).sort((a, b) => a[0] - b[0]);
  const right = [top0, top1].filter((t) => t[0] > hi).sort((a, b) => b[0] - a[0]);
  if (left.length) chain.unshift(left[0]);
  if (right.length) chain.push(right[0]);
  const near = (flag, from = taps) => {
    let best = null;
    for (const v of from)
      if (!best || Math.abs(v[0] - flag[0]) < Math.abs(best[0] - flag[0]))
        best = v;
    return best && Math.abs(best[0] - flag[0]) < 0.08 ? best : null;
  };
  // THE CORNER IS THE LOWEST TAP STACKED OVER THE FLAG (2026-12-15,
  // e1fd1d7e). Under a gable or wing the rep taps the eave corner AND the
  // rake rising from it at nearly the same x; the nearest-in-x one was the
  // rake tap, fitted level with the house tops, so wall C drooped under the
  // traced eave. Below it in the photo is the eave, so take the lowest within
  // a hair of the nearest x; the taps above it are rake, never house tops.
  const corner = (flag) => {
    const n = near(flag);
    if (!n) return null;
    return taps
      .filter((v) => Math.abs(v[0] - n[0]) < 0.01)
      .reduce((lo, v) => (v[1] > lo[1] ? v : lo), n);
  };
  const stackedOver = (c) => (v) => c && Math.abs(v[0] - c[0]) < 0.01 && v[1] < c[1];
  const bc = pts?.[4] ? corner(pts[4]) : null;
  const ab = pts?.[5] ? corner(pts[5]) : null;
  const roofPts = bc && ab && bc !== ab ? [bc, ab] : null;
  // The roof edge ABOVE each house corner: the tap nearest Top A / Top C that
  // is not a front corner. It is how high a wing reaches at the house, which
  // the 3D cut needs (underExistingClipPlane). Absent on a level roof.
  const rest = taps.filter(
    (v) => v !== bc && v !== ab && !stackedOver(bc)(v) && !stackedOver(ab)(v),
  );
  const houseTops = [top0, top1].map((t) => near(t, rest)).filter(Boolean);
  return { chain, roofPts, houseTops };
}

// The new deck under the room (the app's deckForBackend). It rides on every
// wall in wallData, and in roofOnlyOpts for a cover, which has no walls.
// `bWidthIn` is wall B as TYPED: the auto-fit rescales the drawn width, and the
// 8 ft post rule is about real feet.
function deckOf(body) {
  let ws = [];
  try {
    ws = typeof body.wallData === "string" ? JSON.parse(body.wallData) : body.wallData;
  } catch {}
  ws = Array.isArray(ws) ? ws.filter(Boolean) : [];
  const d = (body.roofOnly ? body.roofOnlyOpts : ws.find((w) => w.deck))?.deck;
  const elevIn = parseFloat(d && d.elevIn);
  if (!(elevIn > 0)) return null;
  const b = body.roofOnly
    ? body.roofOnlyWidthIn
    : (ws.find((w) => w.id === "B") || {}).widthIn;
  return {
    elevIn: Math.min(elevIn, 360),
    lattice: ["vinyl", "wood"].includes(d.lattice) ? d.lattice : null,
    skirting: ["horizontal", "vertical"].includes(d.skirting) ? d.skirting : null,
    skirtBoard: d.skirtBoard === true,
    brace: d.brace === true,
    sidePosts: d.sidePosts === true,
    bWidthIn: parseFloat(b) || 0,
  };
}

async function solveScene(body) {
  // A free 3-wall trace (no _roofpts) becomes the clip chain and the two
  // front-corner points; an older capture that stored _roofpts is untouched.
  if (
    body.threeWall &&
    !body.roofPts &&
    Array.isArray(body.roofline) &&
    body.roofline.length >= 3
  ) {
    const { chain, roofPts, houseTops } = threeWallTrace(
      body.roofline,
      body.pts,
    );
    console.log(
      `[render] 3-wall roofline trace: ${chain.length} points, front corners ${roofPts ? "found" : "not found"}`,
    );
    body = { ...body, roofline: chain, roofPts, houseTops };
  }
  const { photoBase64, photoW, photoH } = body;
  let { pts } = body;
  const spec = parseConfig(body);
  const deck = deckOf(body);
  setDeckElevation(deck ? deck.elevIn / 12 : 0);

  // Under-existing captures trace the existing roofline, and its interior
  // vertex nearest (in x) to the front-corner GROUND marker is the front
  // corner's TOP — a free 6th correspondence that pins the corner height.
  // Without it the pose family is ambiguous exactly there and the drawn
  // corner droops below the traced one.
  if (
    Array.isArray(body.roofline) &&
    body.roofline.length >= 2 &&
    pts?.length === 5
  ) {
    const cornerX = pts[4][0];
    let bestV = null;
    for (const v of body.roofline) {
      if (!bestV || Math.abs(v[0] - cornerX) < Math.abs(bestV[0] - cornerX))
        bestV = v;
    }
    if (bestV && Math.abs(bestV[0] - cornerX) < 0.08) {
      pts = [...pts, bestV];
      console.log(
        `[render] corner-top from roofline trace: (${bestV[0].toFixed(3)}, ${bestV[1].toFixed(3)}) — using as 6th solve point`,
      );
    }
  }

  // Resolve which two walls are visible (combo) + solve the camera. When the
  // combo is missing on an ambiguous 3-wall payload this auto-detects it from
  // the capture geometry; camera height is auto-fitted so the structure seats
  // on the patio either way.
  //
  // Single flat wall (1-wall "nook fill"): a 4-point flat capture with no side
  // wall and no combo. Solve a planar pose against wall B and draw only that
  // wall facing the camera — no footprint auto-fit (there's no depth to fit).
  let combo, dims, camParams;
  if (body.threeWall) {
    // Three walls on a FLAT house wall: 4 points tracing the square where the
    // room meets the house, then 2 ground flags at the outer corners. No combo
    // to resolve - all three walls are captured and drawn. See
    // solveCameraThreeWall in pnp.js for the world frame and why the flags are
    // required rather than derived from the configured depth.
    const front = spec.walls.find((w) => w.wall_id === "B") || spec.walls[0];
    const sideA = spec.walls.find((w) => w.wall_id === "A");
    const sideC = spec.walls.find((w) => w.wall_id === "C");
    const side = sideA || sideC || spec.walls[1];
    // A and C may be typed DIFFERENT lengths, and when they are THE HOUSE
    // WALL JOGS (user, 2026-10-20): the front wall stays parallel to the house
    // with square front corners, and the SHORTER side starts at a part of the
    // house that sticks out further. So the room is the DEEPER run, and the
    // shorter side's house end sits forward of the house plane by the
    // difference. They used to be normalized to one depth, which stretched a
    // 29in wall A to 65in on 5d4f7c79 and its 8in keep bay with it. The jog
    // travels as a FRACTION of the depth so auto-fit's depth scan keeps it in
    // proportion, and the solver puts the rep's house clicks on that side out
    // at the bump-out, which is where they were plotted.
    const depthIn =
      Math.max(sideA?.width_in || 0, sideC?.width_in || 0) ||
      side?.width_in ||
      144;
    const jogR = (w) =>
      w?.width_in > 0 ? Math.max(0, 1 - w.width_in / depthIn) : 0;
    dims = {
      wallW_C: (front?.width_in || 168) / 12, // front wall, across the house
      wallW_B: depthIn / 12, // the deeper side = the room's depth
      wallH: (front?.height_in || 96) / 12,
      jogAr: jogR(sideA),
      jogCr: jogR(sideC),
    };
    // UNDER A STUDIO-SHAPED EXISTING ROOF THE HOUSE TOPS ARE AT THE MOUNT
    // HEIGHT (2026-12-16, 2976bcf2). The roof falls from the house to the
    // front wall, so Top A / Top C (where it meets the house) sit higher than
    // the front corners. The solve put all four at the wall top and tilted the
    // camera to make the slope level. The wings on A and C, none on B, say the
    // shape; a gable-shaped roof's house tops are at its level eave.
    const mountIn = spec.roof.mount_height_in || 0;
    if (
      spec.roof.style === "under_existing" &&
      body.includeGableWings === true &&
      (sideA?.gable_glass || sideC?.gable_glass) &&
      !front?.gable_glass &&
      mountIn > (front?.height_in || 0) &&
      front?.height_in > 0
    ) {
      dims.houseK = mountIn / front.height_in;
    }
    const plumb = await plumbFor(photoBase64, pts, photoW, photoH);
    // Auto-fit, not just auto-height: the flags are the ground truth for how
    // far the room projects, and a depth typed into the form that disagrees
    // with them has nowhere to go but into the camera, which LEANS the whole
    // structure. First real capture: 11ft typed vs ~15ft flagged, 15.2px ->
    // 5.3px once the drawn footprint follows the flags.
    // A 3-wall capture needs all three walls in wallData. When one is missing,
    // scene.html's `pick(id, idx)` index fallback silently resolves two of its
    // three slots to the SAME spec — the left side wall and the front wall come
    // out as one wall drawn twice, meeting itself at a corner with no front
    // wall between them, which reads as "A and C joined together". Silent
    // aliasing is the worst possible failure here, so say so.
    const captured3 = new Set(spec.walls.map((w) => w.wall_id));
    const missing3 = ["A", "B", "C"].filter((id) => !captured3.has(id));
    if (missing3.length) {
      console.warn(
        `[render] WARNING: 3-wall capture but wallData has no wall ` +
          `${missing3.join("/")} (got ${[...captured3].join(",") || "none"}). ` +
          `The configurator's wall count does not match the capture — the ` +
          `composite will draw one wall twice.`,
      );
    }
    // Under an existing roof the two roof-edge clicks are the front wall's TOP
    // corners, and they go INTO the fit (see solveCameraThreeWall). Only with
    // exactly six capture points and both clicks, so the indices are the ones
    // the solver expects; every other capture sends the same six as before.
    const roofFit =
      spec.roof.style === "under_existing" &&
      pts.length === 6 &&
      Array.isArray(body.roofPts) &&
      body.roofPts.length === 2;
    const fitPts = roofFit ? [...pts, ...body.roofPts] : pts;
    // UNEQUAL SIDES MEAN ONE OF TWO THINGS, AND THE CLICKS SAY WHICH
    // (2026-11-03). Either the house steps out (a bump-out: the short wall's
    // house corner sits forward, 5d4f7c79, 069494ca), or the house wall is
    // STRAIGHT and part of that side is something existing (a column, a post,
    // the house corner), so the rep measured only the new wall and still
    // plotted the corner ON the house. Reading every short side as a bump-out
    // put that click 4ft from where it was plotted and the fit stretched the
    // room to cope: over the 9 unequal-sided sessions, 7 fit far better
    // straight (d1ad538b 30.7 -> 8.9px, e8f6e090 55.8 -> 5.5, e472d07c
    // 43.8 -> 7.5) and 2 better stepped (069494ca 8.2 vs 86, 5d4f7c79 6.7 vs
    // 22). So solve both and keep the better. Only the CORRESPONDENCE changes:
    // the short wall is still drawn its measured length from the front corner
    // (dims.jogAr/jogCr stay for scene.html).
    const score = (c) => c.meanReprojErr + (c.plausibility || 0);
    const solveWith = (d) => {
      const cam = solveCameraThreeWallAutoFit(fitPts, d, photoW, photoH);
      if (!(d.jogAr > 0 || d.jogCr > 0)) return cam;
      const straight = solveCameraThreeWallAutoFit(
        fitPts, { ...d, jogAr: 0, jogCr: 0 }, photoW, photoH,
      );
      if (score(straight) >= score(cam)) return cam;
      console.log(
        `[render] unequal sides read as a STRAIGHT house wall: ` +
          `${cam.meanReprojErr.toFixed(1)}px stepped -> ` +
          `${straight.meanReprojErr.toFixed(1)}px straight`,
      );
      return straight;
    };
    camParams = solveWith(dims);
    // Straight up from the PHOTO (photo_plumb.js), kept only when the room
    // still lands on the rep's points: on 1f80af67 and 3332879f it drew the
    // room visibly taller to satisfy it, and the fit got worse by 4 and 1.6px.
    // Over 1px worse means the clicks and the photo disagree; the clicks win.
    if (plumb) {
      const up = solveWith({ ...dims, plumb });
      const ok = score(up) <= score(camParams) + 1;
      console.log(
        `[render] photo plumb: roll ${plumb.roll.toFixed(1)} spread ${plumb.spread.toFixed(1)} deg, ` +
          `${camParams.meanReprojErr.toFixed(1)} -> ${up.meanReprojErr.toFixed(1)}px${ok ? "" : ", NOT used"}`,
      );
      if (ok) camParams = up;
    }
    if (camParams.fittedDims) {
      dims.wallW_B = camParams.fittedDims.wallW_B;
      dims.wallW_C = camParams.fittedDims.wallW_C;
    }
    combo = "ABC";
  } else if (body.singleWall) {
    const bWall = spec.walls.find((w) => w.wall_id === "B") || spec.walls[0];
    dims = {
      wallW_C: (bWall?.width_in || 120) / 12,
      wallW_B: 0,
      wallH: (bWall?.height_in || 96) / 12,
    };
    camParams = solveCameraFlatAutoHeight(pts, dims, photoW, photoH);
    combo = "B";
  } else {
    ({ combo, dims, camParams } = resolvePose(
      spec,
      body.wallCombo,
      pts,
      photoW,
      photoH,
    ));
  }

  // The footprint as CONFIGURED, read before auto-fit rewrites the specs below.
  // Reported back to the caller so the preview screen can tell the salesperson
  // when the typed dimensions disagree with the plotted markers — that mismatch
  // is what rolls the camera and makes the whole structure look tilted, and it
  // is invisible in the composite itself.
  const configuredDims = { wallW_B: dims.wallW_B, wallW_C: dims.wallW_C };

  // Footprint auto-fit: if the solve adopted photo-implied wall widths, the
  // DRAWN walls must use them too (scene.html reads the spec widths). Pricing
  // is untouched — this only affects the render. (Single-wall never auto-fits.)
  // A 3-wall payload ALWAYS runs this, auto-fit or not: A and C are separate
  // fields that may legitimately differ, and normalizing both to one depth is
  // the only thing keeping the box closed. Gated on fittedDims it did not fire
  // when the typed dims already matched the flags, so unequal sides that happen
  // to fit drew wall C running past the front wall — which is what the
  // configurator used to refuse outright.
  if (!body.singleWall && (camParams.fittedDims || combo === "ABC")) {
    const byId = (id) => spec.walls.find((w) => w.wall_id === id);
    const sideWall =
      combo === "ABC"
        ? byId("A")
        : combo === "AB"
          ? byId("A") || spec.walls[0]
          : byId("B") || spec.walls[0];
    const farSideWall = combo === "ABC" ? byId("C") : null;
    const frontWall =
      combo === "ABC"
        ? byId("B")
        : combo === "AB"
          ? byId("B") || spec.walls[1]
          : byId("C") || spec.walls[1];
    // Scale the wall frame AND its panel units by the same factor — the units
    // carry absolute widths from the config, and leaving them unscaled makes
    // the panels overflow past the resized frame.
    const rescale = (wall, newWidthIn) => {
      if (!wall || !wall.width_in) return;
      const f = newWidthIn / wall.width_in;
      wall.width_in = newWidthIn;
      for (const u of wall.units || []) u.width_in *= f;
      if (wall.frame_widths_in)
        wall.frame_widths_in = wall.frame_widths_in.map((v) => v * f);
    };
    // Each side to its OWN length: the deeper one is the room's depth, the
    // other stops short of the house by its jog (see the 3-wall dims).
    rescale(sideWall, dims.wallW_B * 12 * (1 - (dims.jogAr || 0)));
    rescale(farSideWall, dims.wallW_B * 12 * (1 - (dims.jogCr || 0))); // no-op unless 3-wall
    rescale(frontWall, dims.wallW_C * 12);
  }

  // WALL C IS THE MIRROR OF WALL A, so its panels read the other way round.
  //
  // Both side walls are drawn running house -> front in their own local +x
  // (verified: A is rot.y=-PI/2, C is rot.y=PI/2 WITH scale.x=-1, and the flip
  // cancels the rotation). So unit 1 sits at the house on BOTH — which is what
  // the far-side slot was built to do deliberately, on the reasoning that the
  // two sides should "read in the same direction".
  //
  // They should not. The rep configures a wall the way they stand in front of
  // it, and A and C are approached from opposite sides of the room: facing wall
  // A from outside, the house is on your LEFT; facing wall C from outside, the
  // FRONT corner is on your left. Same reason the 2D builder needs no
  // orientation label — you read each wall the way you walk up to it. Wall A
  // was always right and nobody noticed C was not, because from the composite's
  // one viewpoint a side wall is a few degrees off edge-on. The 3D viewer shows
  // it head-on, which is how this surfaced (user, 2026-09-17: a door plotted at
  // the far left of wall C came out at the house end).
  //
  // Reversed HERE, not in scene.html, because doorSpots() walks the same units
  // in the same order to project each bay — `along("far", t)` runs t=0 at the
  // house — so a flip in the page alone would put the door in the picture and
  // the door in the PROMPT at opposite ends of the same wall. This is the one
  // point both of them read from, and /render and /scene share it, so the
  // composite and the viewer cannot disagree either.
  //
  // ABC only. In the 2-wall BC pair wall C is the FRONT wall (cSpec), a
  // different slot with a different transform, and it has always been correct.
  if (combo === "ABC") {
    const farSide = spec.walls.find((w) => w.wall_id === "C");
    if (farSide && Array.isArray(farSide.units)) farSide.units.reverse();
    // Its frames are in the same left-to-right order as its units.
    if (farSide && Array.isArray(farSide.frame_widths_in))
      farSide.frame_widths_in.reverse();
  }

  // After the reversal, so every wall's units are in its own local-x order.
  const snapped = snapExistingToKeep(
    spec.walls,
    combo,
    dims,
    camParams,
    body.keepRegions,
    photoW,
    photoH,
  );
  if (snapped.length)
    console.log(
      `[render] existing bays placed on the keep trace: ${snapped.join(", ")}`,
    );

  // ── Under-existing: build the walls to the ROOF EDGE, not to the header ──
  //
  // The six solve points fix the header where the room meets the HOUSE. On an
  // under-existing job the overhang is cut off flush with the new wall, so the
  // wall actually runs up to the roof's outer edge — higher, and nothing in
  // those six points knows by how much. The rep clicks it (camera.tsx points
  // 7-8) and it back-projects onto the front wall plane for a real height:
  // measured on test5, 8.42ft and 8.65ft against a 7.50ft header.
  //
  // Raising solvedHeight is the WHOLE change downstream: scene.html already
  // stamps it onto every wall spec and scales the transom/kneewall by the same
  // factor, so the units simply build taller. That replaces the old infill
  // panel above the header — a band of glass with its own posts that read as
  // "framing extending up above the units" (user, 2026-09-02). The 2D roofline
  // clip still trims the top, which is what tapers the walls back down to the
  // clicked header at the house end.
  let wallsToRoofEdge = false;
  if (
    body.threeWall &&
    spec.roof.style === "under_existing" &&
    Array.isArray(body.roofPts) &&
    body.roofPts.length >= 1
  ) {
    const hs = body.roofPts
      .map(([nx, ny]) =>
        heightAtPlaneZ(
          camParams,
          nx * photoW,
          ny * photoH,
          photoW,
          photoH,
          dims.wallW_B,
        ),
      )
      .filter((h) => typeof h === "number" && isFinite(h));
    // MAX, not the average. The two clicks rarely agree — the roof edge is a
    // straight line in the photo but the two corners sit at different depths, so
    // reading them back gives two slightly different heights (7.99 and 7.55 on
    // test5). Averaging draws the taller corner SHORT, and a wall that stops
    // below the clip line leaves a wedge of photo at exactly that corner (the
    // "top B and C corner" notch, user 2026-09-02). Overshoot costs nothing:
    // the roofline clip trims the top back to the clicked line either way, so
    // building to the taller click lands the silhouette ON the line at both
    // ends instead of splitting the difference and missing at both.
    const h = hs.length ? Math.max(...hs) : null;
    const solved = camParams.solvedHeight || dims.wallH;
    // A roof edge BELOW the header, or more than half again above it, is a
    // mis-click (the ceiling behind the fascia, or a tap up on the roof
    // itself). Keep the header and say so rather than drawing a tower.
    // Within 3% ABOVE is agreement too, the mirror of the 3% below: the fit
    // puts these clicks level with the house tops, so they read back a few
    // hundredths over or under the header at random (7.02 vs 7.00 on
    // b19fc1b5). Raising on that noise switched UE_FILL off, which is the
    // ONLY thing that draws an under-existing wing, so wings came and went
    // with which side of the header the noise landed (user, 2026-10-19).
    if (h && h > solved * 1.03 && h < solved * 1.5) {
      console.log(
        `[render] under-existing: walls to the roof edge, ` +
          `${h.toFixed(2)}ft (header solved at ${solved.toFixed(2)}ft)`,
      );
      // FROM HERE ON `solvedHeight` ANSWERS A DIFFERENT QUESTION: "how tall do
      // the walls build", not "where does the room meet the house". Raising it
      // is the whole change downstream -- scene.html stamps it onto every wall
      // spec and scales the transom and kneewall by the same factor, so the
      // units simply build taller, and UE_FILL goes off because there is no
      // longer an overshoot to clip back.
      //
      // The header used to be stashed here as `camParams.headerHeight` for the
      // 3D clip plane, which ran from the header at the house up to this roof
      // edge at the front. That plane is LEVEL now, at this same value (see
      // underExistingClipPlane and the 2026-09-19 report the slope caused), so
      // nothing reads the header any more and keeping it would be write-only
      // state riding all the way out to the browser in the payload.
      camParams.solvedHeight = h;
      wallsToRoofEdge = true;
    } else if (h && (h >= solved * 1.5 || h < solved * 0.97)) {
      // Within 3% UNDER the header is agreement, not a mis-click: the roof-edge
      // clicks are fitted level with the house-side tops (roofFit above), so
      // they read back at the header to within the fit's own error.
      console.warn(
        `[render] WARNING: roof-edge points back-project to ${h.toFixed(2)}ft ` +
          `against a ${solved.toFixed(2)}ft header — ignoring them and building ` +
          `to the header. Points 7-8 go on the roof's OUTER edge, out past the ` +
          `posts, not on the ceiling behind it.`,
      );
    }
  }

  // Under the line, always (traceFloorHeight). Lowering also turns the fill
  // back ON (wallsToRoofEdge off): the walls now stop below the line and the
  // gap up to it is the frame fill, clipped to the trace like every other.
  // Past 25% the trace is a mis-click, so keep what was built.
  if (spec.roof.style === "under_existing" && Array.isArray(body.roofline)) {
    const solved = camParams.solvedHeight || dims.wallH;
    // Only past 6px: under that the overlap is inside the top rail and does
    // not show, and lowering would only widen the band on sessions that
    // already looked right (22dbf9a1/2e71aae7 sat at +4px).
    const fl = traceFloorHeight(camParams, dims, combo, body.roofline, photoW, photoH);
    const low = fl && fl.overPx > 6 ? fl.low : null;
    if (low != null && low < solved * 0.99 && low > solved * 0.75) {
      console.log(
        `[render] under-existing: walls lowered under the traced line, ` +
          `${solved.toFixed(2)} -> ${low.toFixed(2)}ft`,
      );
      camParams.solvedHeight = low;
      wallsToRoofEdge = false;
    } else if (low != null && low <= solved * 0.75) {
      console.warn(
        `[render] WARNING: the traced roofline dips to ${low.toFixed(2)}ft against ` +
          `${solved.toFixed(2)}ft walls; not lowering (a mis-traced point?)`,
      );
    }
  }

  // A wing room: walls at the header, roof higher at the house. Read that
  // height off the trace for the 3D cut (underExistingClipPlane). Not on the
  // raised path, whose walls already stand level at the roof edge.
  // WITH NO EXTRA TAP NEAR THE HOUSE, TOP A AND TOP C ARE THE ROOF THERE
  // (2026-12-15, 639d47d3: studio wings on, the trace only the two front
  // corners, and the 3D view cut flat with no wings while the photo showed
  // them). Points 1-2 go where the roof's underside meets the house. Wing or
  // gable rooms only, so a walls-only room's 3D view is unchanged.
  const houseTops =
    Array.isArray(body.houseTops) && body.houseTops.length
      ? body.houseTops
      : body.threeWall && body.includeGableWings === true && Array.isArray(body.pts) && body.pts.length >= 2
        ? [body.pts[0], body.pts[1]]
        : [];
  if (
    !wallsToRoofEdge &&
    spec.roof.style === "under_existing" &&
    houseTops.length
  ) {
    const hs = houseTops
      .map(([nx, ny]) =>
        heightAtPlaneZ(camParams, nx * photoW, ny * photoH, photoW, photoH, 0),
      )
      .filter((h) => typeof h === "number" && isFinite(h));
    const hh = hs.length ? Math.max(...hs) : null;
    const solved = camParams.solvedHeight || dims.wallH;
    if (hh && hh > solved * 1.03 && hh < solved * 2) {
      camParams.houseRoofHeight = hh;
      console.log(
        `[render] under-existing wings: roof at the house ${hh.toFixed(2)}ft, ` +
          `header ${solved.toFixed(2)}ft`,
      );
    }
  }

  const reproErr = reprojectionError(camParams);
  console.log(`[render] reprojection error: ${reproErr.toFixed(1)}px`);
  // The FULL solve used to be dumped here as pretty-printed JSON -- several
  // hundred lines of coordinate arrays per render, which is what you page
  // through during an incident to reach the one line you wanted. The summary
  // carries what is actually read; RENDER_LOG_CAMERA=true restores the dump.
  if (process.env.RENDER_LOG_CAMERA === "true") {
    console.log("Camera payload:", JSON.stringify(camParams, null, 2));
  } else {
    const p = camParams.position || {};
    const f = camParams.fittedDims;
    const n = (v, d = 1) => (typeof v === "number" ? v.toFixed(d) : "?");
    console.log(
      `[render] solve: cam=(${n(p.x)}, ${n(p.y)}, ${n(p.z)}) ` +
        `fovY=${n(camParams.fovY)} height=${n(camParams.solvedHeight, 2)}ft ` +
        (f ? `fitted=${n(f.wallW_B, 1)}x${n(f.wallW_C, 1)} ` : "") +
        `plausibility=${camParams.plausibility ?? "?"} ` +
        `cheirality=${camParams.cheirality ?? "?"}`,
    );
  }

  // Warn if error is high — result may look skewed. The assumed-K Euclidean PnP
  // floors around ~16px on hand-clicked markers, so only flag clearly bad solves.
  if (reproErr > 30) {
    console.warn(
      `[render] WARNING: high reprojection error (${reproErr.toFixed(1)}px) — config dimensions may not match photo, or markers were mis-clicked`,
    );
  }
  // A solve PINNED to the end of the fov sweep is standing in for geometry that
  // does not fit. plausibilityPenalty cannot catch it on its own: it starts at
  // fovY < 35 while the candidate list bottoms out at 40, so a pose that wants a
  // telephoto lens scores zero penalty and looks healthy.
  //
  // A hand-held phone is roughly 50-70 degrees vertical. When the optimiser
  // bottoms out at 40 it is buying agreement with a long lens and a camera far
  // off to one side, because no plausible camera sees the clicked points as a
  // rectangle. Seen on a real 3-wall capture whose two ground flags were planted
  // along the house rather than out from it: 10.3px mean error (well under the
  // 30px bar), fovY pinned at 40, camera 22ft off to the side, and a composite
  // with the room sheared sideways.
  const fovPinned =
    camParams.fovY <= 40.5
      ? "narrowest"
      : camParams.fovY >= 79.5
        ? "widest"
        : null;
  if (fovPinned) {
    console.warn(
      `[render] WARNING: camera solve pinned to the ${fovPinned} field of view ` +
        `(fovY=${camParams.fovY.toFixed(1)}deg). The clicked points probably do not ` +
        `describe a rectangle in this photo - on a 3-wall capture check that the two ` +
        `ground flags run OUT from the house, not along it.`,
    );
  }

  // Cheirality failure means the pose put geometry behind the camera — it won't
  // rasterize cleanly. Should not happen now that PnP enforces it, but surface it.
  if (camParams.cheirality === false) {
    console.warn(
      `[render] WARNING: cheirality failed — PnP could not place all markers in front of the camera`,
    );
  }

  // Build payload for scene.html
  const payload = {
    photoDataUrl: `data:image/jpeg;base64,${photoBase64}`,
    camera: camParams,
    walls: spec.walls,
    roof: spec.roof,
    frameColour: spec.frameColour,
    shingleRGB: null, // sampled inside browser
    photoW,
    photoH,
    // Debug overlay (clicked-marker dots + spheres) — off unless the caller
    // opts in OR RENDER_DEBUG=1 is set on the renderer, so it never ends up
    // baked into a composite that goes to the AI repaint step.
    debug: body.debug === true || process.env.RENDER_DEBUG === "1",
    // Manual vertical nudge (feet) to seat the structure on the ground.
    dropFt: parseFloat(body.dropFt) || 0,
    // Under-existing: traced existing-roof underside polyline (normalized image
    // coords, left->right). The renderer clips walls to this line and draws a
    // header beam instead of a new roof. Null/absent for all other roof styles.
    roofline: Array.isArray(body.roofline) ? body.roofline : null,
    // Under-existing: false = "walls only" (keep the existing roof above, run the
    // walls up to it as a plain glass continuation); true/absent = add a new
    // gable/wing accent above the header. No effect on other roof styles.
    includeGableWings: body.includeGableWings !== false,
    // Which two walls to draw (AB → A+B, BC → B+C) — the RESOLVED combo (explicit,
    // implied, or geometrically auto-detected), so scene.html always matches the
    // camera solve above. "B" = single flat wall (see singleWall).
    wallCombo: combo,
    // Single flat wall (1-wall "nook fill"): scene.html draws only wall B in the
    // z=0 plane facing the camera — no side wall, no roof, no gable.
    singleWall: body.singleWall === true,
    threeWall: body.threeWall === true,
    // The walls already reach the roof edge (see above), so scene.html must NOT
    // add the infill panel above the header on top of them.
    wallsToRoofEdge,
    // Roof only: draw a ledger + two posts instead of walls. `roofOnlyRoof` is
    // the SHAPE (gable/studio) — "roof_only" is a product style, not a shape,
    // and buildRoof only understands shapes.
    roofOnly: spec.roofOnly === true,
    roofOnlyRoof: body.roofOnlyRoof === "gable" ? "gable" : "studio",
    // The POST height in feet. The spec height is the ledger (what was
    // clicked); the eave sits one rise below it — see the roofOnly block in
    // renderScene.
    roofOnlyPostFt: spec.roofOnlyPostFt || 0,
    // The rest of the cover: how many posts, whether a wing or the gable is
    // filled solid and with what, the ceiling colour and whether a gutter was
    // sold. Already validated by tasks.py's _parse_roof_only_opts, so this only
    // has to survive a caller that skipped it (a harness, an old Celery).
    roofOnlyOpts:
      body.roofOnlyOpts && typeof body.roofOnlyOpts === "object"
        ? body.roofOnlyOpts
        : null,
    // Screen rooms (2_inch): structure-wide kneewall / chairrail / handrail.
    // These span whole walls rather than individual units, so they arrive
    // alongside wallData rather than inside it. Null for every other line.
    screenOptions:
      body.screenOptions && typeof body.screenOptions === "object"
        ? body.screenOptions
        : null,
    // True when the walls are insect screen rather than glass. Drives the panel
    // material: matte dark mesh, no sky sheen, no clearcoat.
    isScreenRoom: spec.wallSystem === "2_inch",
    deck,
    // Which AI repaint consumes this composite. "kontext" (image editing) wants
    // photoreal glass with visible sky reflections — the model anchors to input
    // pixels. Canny wants the legacy low-reflection glass (frame edge contrast).
    repaintMode: typeof body.repaintMode === "string" ? body.repaintMode : null,
    // The house's siding colour, "#RRGGBB", for vinyl/hardieboard solids,
    // sent only when the rep matched it. Absent = today's fixed siding
    // colours, byte for byte.
    // The app sends it ON EACH WALL in wallData (so it rides every path that
    // already carries wallData); a harness may send it top-level.
    sidingHex: [
      body.sidingHex,
      (() => {
        try {
          const ws = typeof body.wallData === "string" ? JSON.parse(body.wallData) : body.wallData;
          return (Array.isArray(ws) ? ws.find((w) => w && w.sidingHex) : null)?.sidingHex;
        } catch {
          return null;
        }
      })(),
      // A patio cover has no walls; its colour rides in roofOnlyOpts.
      body.roofOnlyOpts && body.roofOnlyOpts.sidingHex,
    ].find((v) => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v)) ?? null,
  };

  // A nonzero dropFt is the ONLY thing that shifts the structure vertically in
  // world space — a negative value lifts it off the ground (floats). Surface it
  // so a stray .env value can't silently float the whole structure.
  console.log(
    `[render] dropFt=${payload.dropFt} (negative lifts the structure UP), ` +
      `solvedHeight=${camParams.solvedHeight}ft`,
  );

  // configuredDims is the footprint as TYPED, captured before the auto-fit
  // rewrites the specs. render3D reports it back so the preview screen can tell
  // the rep their dimensions disagree with their markers — so it has to cross
  // the split. Leaving it behind is what broke every preview on 2026-09-16:
  // `configuredDims is not defined`, thrown inside the render handler where
  // node --check cannot see it and no test that renders scene.html directly
  // ever runs. Anything render3D reads must come back through here.
  return {
    payload,
    spec,
    combo,
    dims,
    camParams,
    photoW,
    photoH,
    reproErr,
    configuredDims,
  };
}

async function render3D(body) {
  const {
    payload,
    spec,
    combo,
    dims,
    camParams,
    photoW,
    photoH,
    reproErr,
    configuredDims,
  } = await solveScene(body);

  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64");
  const sceneFile = path.resolve(__dirname, "scene.html");
  const sceneURL = `file://${sceneFile}?config=${encodeURIComponent(payloadB64)}`;

  const b = await getBrowser();
  const page = await b.newPage();

  try {
    // Never serve a cached scene.html. The browser instance is reused across
    // renders (getBrowser), so a cached file:// resource could keep serving an
    // OLD scene.html after edits — the edits then silently never reach the
    // composite even though the file on disk changed. Force a fresh read every
    // render so scene.html edits ALWAYS take effect without a renderer restart.
    await page.setCacheEnabled(false);

    // Serve three.js from disk. Everything else continues untouched -- a
    // request that is never continued hangs the page load, so the handler
    // cannot have a path that simply returns.
    if (THREE_LOCAL) {
      await page.setRequestInterception(true);
      page.on("request", (req) => {
        try {
          if (req.url() === THREE_CDN_URL) {
            return req.respond({
              status: 200,
              contentType: "application/javascript",
              body: THREE_LOCAL,
            });
          }
        } catch (e) {
          /* fall through to continue() */
        }
        req.continue().catch(() => {});
      });
    }

    await page.setViewport({
      width: photoW,
      height: photoH,
      deviceScaleFactor: 1,
    });

    // Inject shingle sampler before scene script runs
    await page.evaluateOnNewDocument(() => {
      window.__shingleSampler = true;
    });

    page.on("console", (msg) => console.log("[browser]", msg.text()));
    // domcontentloaded, NOT networkidle0. The real gate is the
    // waitForFunction below -- the scene sets window.__result when it is
    // finished -- and networkidle0 additionally waits out a 500ms quiet
    // window that guards nothing. Measured over 7 loads of the same page:
    // networkidle0 561ms median, domcontentloaded 18ms, and THREE is defined
    // at return in BOTH (a classic blocking <script src> has executed by
    // DOMContentLoaded), so nothing downstream can see the difference.
    await page.goto(sceneURL, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });

    // The scene sets window.__result = { composite, mask } when both render
    // passes finish, or window.__error on failure.
    await page
      .waitForFunction(
        () => window.__result !== undefined || window.__error !== undefined,
        { timeout: 20000 },
      )
      .catch(() => {});

    const renderError = await page.evaluate(() => window.__error);
    if (renderError) throw new Error(`Scene error: ${renderError}`);

    const result = await page.evaluate(() => window.__result);
    if (!result || !result.composite) throw new Error("No result from scene");

    // Strip data-URL prefixes → raw base64 strings.
    const strip = (d) => (d ? d.replace(/^data:image\/\w+;base64,/, "") : null);
    const vis = visibleWalls(combo, dims, camParams);
    const spots = doorSpots(
      spec.walls,
      combo,
      dims,
      camParams,
      vis,
      photoW,
      photoH,
    );
    // The prompt is built from these two, and both degrade silently when they
    // are missing — so say them out loud. A renderer that has not been
    // restarted prints nothing here at all, which is the answer to "why did the
    // position sentence not show up".
    console.log(
      `[render] visible walls: ${(vis || []).join("+") || "none"} | door spots: ` +
        (spots.length
          ? spots.map((s) => `${s.wall}@${s.t.toFixed(3)}`).join(", ")
          : "none"),
    );
    return {
      composite: strip(result.composite),
      mask: strip(result.mask),
      glassMask: strip(result.glassMask),
      shadowMask: strip(result.shadowMask),
      sidingMask: result.sidingMask ? strip(result.sidingMask) : null,
      sidingHex: payload.sidingHex,
      combo,
      // Which walls the camera can see. Same contract as : the renderer
      // is the one thing that knows what it actually drew, and the backend must
      // build the prompt from this rather than from the request.
      visibleWalls: vis,
      // Where each visible door sits across the picture (0 = the structure's
      // leftmost drawn edge, 1 = its rightmost). The prompt turns this into one
      // short positional phrase, because "a door exists" is not enough to place
      // it when the door is the farthest, smallest unit in the frame.
      doorSpots: spots,
      // Roof only: posts in view and whether the gable's centre post is one
      // of them, so the prompt can state the count. null otherwise.
      coverPosts: result.coverPosts || null,
      // Whether the prompt is allowed to talk about the roof at all.
      roofVisible: roofVisible(
        // spec.roof.style. parseConfig returns { walls, roof, ... } and has no
        // top-level `style`, so this read `undefined` for a year: the GABLE
        // branch was dead and every roof was tested with the studio plane.
        // Measured on a gable room with the camera close in off one side --
        // called false where the gable test says true, so the shingle sentence
        // was dropped on a roof in plain view.
        spec.roof.style,
        dims,
        camParams,
        result.roofRise,
        result.roofDrawn,
      ),
      // How well the configured structure actually fits the captured markers.
      // reprojErr is in photo pixels: the assumed-K Euclidean PnP floors around
      // ~16px on hand-clicked markers, so >30 means the box cannot be aligned
      // and the solver has rolled the camera to compromise.
      fit: {
        reprojErr: Math.round(reproErr * 10) / 10,
        // Ground markers vs the whole set. The three ground points are
        // height-independent, so a LOW ground error next to a high mean means
        // the footprint is fine and the two TOP markers are the problem — they
        // were clicked at heights no single wall height can satisfy, and the
        // solver twists the box splitting the difference.
        groundErr: Math.round((camParams.groundReprojErr || 0) * 10) / 10,
        // What the markers imply vs what was typed. The solver deliberately
        // ignores the configured height (absolute sweep), so a large gap means
        // the top markers, not the config, are placing the roofline.
        configuredHeightFt: Math.round(dims.wallH * 10) / 10,
        solvedHeightFt: Math.round((camParams.solvedHeight || 0) * 10) / 10,
        configuredFt: {
          side: Math.round(configuredDims.wallW_B * 10) / 10,
          front: Math.round(configuredDims.wallW_C * 10) / 10,
        },
        drawnFt: {
          side: Math.round(dims.wallW_B * 10) / 10,
          front: Math.round(dims.wallW_C * 10) / 10,
        },
      },
    };
  } finally {
    // Closing a page on a browser that already died throws — never let that
    // rejection escape and crash the process.
    await page.close().catch(() => {});
  }
}

// ─── Routes ───────────────────────────────────────────────────────────────────

// Reports the BROWSER, not just the process. Express answers long before
// Chrome is warm and keeps answering after Chrome dies, so a bare {status:"ok"}
// cannot tell "up" from "up and failing every render" — which is the state that
// costs a debugging session. Always 200: a disconnected browser is not a reason
// to restart the container, `getBrowser()` relaunches on the next render.
// The 3D VIEWER's scene, with no Chrome involved.
//
// Same solve, same wall specs, same camera as the composite — solveScene is
// the one implementation and both routes call it, so the structure the rep
// rotates is the structure that gets rendered. What differs is only what is
// STRIPPED and what is ADDED:
//
//   - photoDataUrl goes. The viewer draws a plain sky, and the photo is the
//     bulk of the payload (a megabyte of base64 for a few KB of geometry).
//   - clipPlane arrives for under-existing, because those walls are built too
//     tall and the 2D pass that hides the excess cannot follow a moving
//     camera. See underExistingClipPlane.
//
// Never serves a render, so no Puppeteer, no browser, no queue: this is a few
// milliseconds of linear algebra and it is safe to call on every open.
app.post("/scene", async (req, res) => {
  try {
    const { payload, camParams, dims, photoW, photoH } = await solveScene(
      req.body,
    );
    const { photoDataUrl, ...rest } = payload;
    const clipPlane =
      payload.roof && payload.roof.style === "under_existing"
        ? underExistingClipPlane(camParams, dims)
        : null;
    if (clipPlane)
      console.log(
        clipPlane.level
          ? `[scene] under-existing clip: level at ${clipPlane.cutFt}ft, the height ` +
              `the walls were built to`
          : `[scene] under-existing clip: ${clipPlane.houseFt}ft at the house ` +
              `falling to ${clipPlane.cutFt}ft at the front (wings)`,
      );
    res.json({ ...rest, viewer: true, clipPlane });
  } catch (e) {
    console.error("[scene] error:", e.message);
    res.status(500).json({ error: e.message });
  }
});

// The viewer page itself. The SAME scene.html the composite renders through,
// served rather than copied — a copy in the web bundle would be a second
// sunroom geometry to keep in step, which is the one thing this feature must
// not create. The API relays it so the renderer stays off the public network.
app.get("/scene.html", (_, res) =>
  res.sendFile(path.resolve(__dirname, "scene.html")),
);

app.get("/health", (_, res) =>
  res.json({ status: "ok", browser: browserConnected(browser) }),
);

app.post("/render", async (req, res) => {
  const start = Date.now();
  try {
    const { pts, photoBase64, photoW, photoH } = req.body;

    // 5+ points for the L-shaped 2-wall capture; a single flat wall sends 4.
    const needPts = req.body.singleWall ? 4 : req.body.threeWall ? 6 : 5;
    if (!pts || pts.length < needPts)
      return res.status(400).json({ error: `Need ${needPts} pts` });
    if (!photoBase64)
      return res.status(400).json({ error: "Need photoBase64" });
    if (!photoW || !photoH)
      return res.status(400).json({ error: "Need photoW and photoH" });

    // If a render fails because the Puppeteer browser died mid-request, relaunch
    // a fresh one and try ONCE more before giving up. Otherwise a single browser
    // crash would fail the whole request and force the Python fallback.
    //
    // The whole result object is passed through, NOT a hand-listed set of
    // fields. It used to be destructured into `composite, mask, glassMask,
    // shadowMask, combo, fit` in three places — the two attempts and res.json —
    // so a field added to render3D's return reached the backend only if you
    // remembered all three. doorSpots was added to the return and to neither of
    // the others (2026-09-03): the renderer computed the door's position
    // correctly on every render and then dropped it on the floor, and because a
    // missing doorSpots degrades to the old wording, the only symptom was a
    // prompt that looked exactly like the one before the feature existed. A
    // restart could never have fixed it.
    let out;
    try {
      out = await render3D(req.body);
    } catch (firstErr) {
      console.warn(
        `[render] first attempt failed (${firstErr.message}) — relaunching browser and retrying`,
      );
      try {
        if (browser) await browser.close().catch(() => {});
      } catch {}
      browser = null;
      out = await render3D(req.body);
    }

    console.log(
      `[render] completed in ${Date.now() - start}ms ` +
        `(composite ${out.composite.length}b, mask ${out.mask ? out.mask.length + "b" : "none"})`,
    );
    // The composite, the exact structure mask, the RESOLVED wall combo
    // (explicit / inferred / geometrically auto-detected), which walls the
    // camera can see and where any visible doors sit across the picture. The
    // backend MUST build the AI prompt from the combo — a prompt describing one
    // wall pair over a composite showing the other repaints a scrambled
    // patchwork of panels trying to satisfy both.
    res.json(out);
  } catch (err) {
    console.error("[render] error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────

// Only when run directly. Requiring this file from a test must not bind the
// port (the renderer is usually already running on it) or leave a live server
// + Puppeteer holding the process open.
if (require.main === module) {
  app.listen(PORT, async () => {
    console.log(`[server] 3D renderer listening on :${PORT}`);
    // Warm up browser
    try {
      await getBrowser();
      console.log("[server] Puppeteer browser ready");
    } catch (err) {
      console.error("[server] Browser warmup failed:", err.message);
    }
  });
}

module.exports = {
  parseConfig,
  getPnPDims,
  roofVisible,
  // Exported so a test can drive the REAL functions instead of a hand copy.
  // test_visible_walls.js mirrored visibleWalls for a year and could not have
  // caught the roofVisible call site passing the wrong argument.
  visibleWalls,
  doorSpots,
  snapExistingToKeep,
  solveScene,
  underExistingClipPlane,
  threeWallTrace,
  traceFloorHeight,
};
