// Which walls the camera can see (2026-09-03).
//   node tests/test_visible_walls.js
//
// Mirrors visibleWalls() in server.js. The prompt may only describe what is in
// the composite, and the door clause is the acute case: it is the highest-
// emphasis sentence in the gpt instruction ("Pay very close attention to the
// door ... exactly as drawn in the composite"), so naming a door on a hidden
// wall is not a risk of a hallucination, it is an instruction to produce one.
//
// The case that forced this — session eaf356c5. A 3-wall room, six units, the
// single door on wall C. The camera solves to x = -6.37 with wall C at x = 12,
// so C faces away and is occluded by A and B. Eight generations in a row put a
// door on a wall that has none. Eight for eight out of a stochastic model is
// the tell: it was not guessing, it was obeying.
const assert = require("node:assert");
const path = require("node:path");
const pnp = require(path.resolve(__dirname, "..", "pnp.js"));

// Mirror of server.js. The room is a rectangle, so a back-facing side wall is
// always fully hidden behind the other two and a plain normal test is exact.
//   side  x = 0        outward -x   seen from camera.x < 0
//   front z = wallW_B  outward +z   seen from camera.z > wallW_B
//   far   x = wallW_C  outward +x   seen from camera.x > wallW_C
function visibleWalls(combo, dims, camParams) {
  const p = camParams && camParams.position;
  if (!p) return null;
  const seesSide = p.x < 0;
  const seesFront = p.z > dims.wallW_B;
  const seesFar = p.x > dims.wallW_C;
  const out = [];
  if (combo === "B") return ["B"];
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

const dims = { wallW_B: 10, wallW_C: 12, wallH: 7 };
const at = (x, z) => ({ position: { x, y: 5, z } });

// Standing off the LEFT front corner — the ordinary spot for these photos. The
// far side wall is behind the room and must not be described.
assert.deepStrictEqual(visibleWalls("ABC", dims, at(-6.37, 19.92)), ["A", "B"]);
// Mirror it: standing off the RIGHT front corner flips which side is hidden.
assert.deepStrictEqual(visibleWalls("ABC", dims, at(18, 19.92)), ["B", "C"]);
// Square-on to the front: BOTH side walls are edge-on and face away.
assert.deepStrictEqual(visibleWalls("ABC", dims, at(6, 25)), ["B"]);
// A 2-wall L reports the pair it actually drew, under either combo.
assert.deepStrictEqual(visibleWalls("AB", dims, at(-6, 20)), ["A", "B"]);
assert.deepStrictEqual(visibleWalls("BC", dims, at(-6, 20)), ["B", "C"]);
// One flat wall is drawn facing the camera by construction.
assert.deepStrictEqual(visibleWalls("B", dims, at(0, 20)), ["B"]);
// No camera solved -> null, which the prompt reads as "describe every wall",
// i.e. exactly the old behaviour. Failing OPEN matters: describing a door that
// IS on screen still beats describing none.
assert.strictEqual(visibleWalls("ABC", dims, {}), null);
console.log("visible walls: a back-facing side wall is never described");

// ── The real capture, end to end ─────────────────────────────────────────────
// The six tapped points from session eaf356c5, straight out of its draft. Solve
// them the way server.js does and require wall C to come back hidden. This is
// the check that would have caught the bug: everything upstream of it was
// working, and everything downstream faithfully described a wall nobody drew.
const pts = [
  [0.2242978936810431, 0.3239719157472417],
  [0.539493480441324, 0.3811434302908726],
  [0.5409979939819458, 0.6770310932798396],
  [0.22053660982948844, 0.7342026078234705],
  [0.7892427281845535, 0.7462387161484454],
  [0.4153711133400201, 0.8866599799398195],
];
const log = console.log;
console.log = () => {};
const cam = pnp.solveCameraThreeWallAutoFit(pts, { ...dims }, 2000, 1500);
console.log = log;
const fitted = cam.fittedDims || dims;
const vis = visibleWalls("ABC", fitted, cam);
assert.ok(cam.position.x < 0, `camera should sit left of the room, got x=${cam.position.x}`);
assert.ok(!vis.includes("C"), `wall C carries the door and must be hidden, got ${vis}`);
assert.ok(vis.includes("A") && vis.includes("B"), `A and B are in frame, got ${vis}`);
log(
  `eaf356c5: camera x=${cam.position.x.toFixed(2)}, wall C at x=${fitted.wallW_C.toFixed(2)}` +
    ` -> visible ${vis.join("+")}, so the door on C is never described`,
);

// ── visibleWalls() must be reachable from render3D ───────────────────────────
// It was not, on the first attempt. The declaration went in at column 0 — so it
// LOOKED module-level — but landed between `function parseConfig` and that
// function's closing brace, which scopes it to parseConfig. JS does not care
// about indentation, `node --check` passes, and the renderer only fails when a
// render actually runs: "[render] error: visibleWalls is not defined", after
// the composite was already drawn.
//
// That is the third time this file has produced this exact class of bug
// (CLAUDE.md, 2026-09-01: two ReferenceErrors in one session from consts
// declared in the wrong function). So check it rather than trusting the eye.
//
// The invariant, for a prettier-formatted file where ONLY top-level functions
// start at column 0: a column-0 `function` is genuinely top-level iff every
// column-0 function before it has already been closed by a column-0 `}`.
// doorSpotsFn is hoisted so the ordinal section at the end of this file can
// use the SAME extracted function instead of grabbing it out of source twice.
let doorSpotsFn;
{
  const fs = require("node:fs");
  const src = fs
    .readFileSync(path.resolve(__dirname, "..", "server.js"), "utf8")
    .split("\n");
  let opened = 0,
    closed = 0,
    depthAtDecl = null;
  for (const line of src) {
    if (/^(async )?function \w+/.test(line)) {
      if (/^(async )?function visibleWalls\b/.test(line)) depthAtDecl = opened - closed;
      opened++;
    } else if (/^}\s*$/.test(line)) closed++; // a BARE close brace: how
    // prettier ends a function declaration. Not `});` (a call), not
    // `} = require(...)` (a destructure) — both start with } at column 0 and
    // counting them made this read -3.
  }
  assert.notStrictEqual(depthAtDecl, null, "visibleWalls() is gone from server.js");
  assert.strictEqual(
    depthAtDecl,
    0,
    `visibleWalls() is nested ${depthAtDecl} function(s) deep — render3D cannot ` +
      `see it, and the renderer will throw only once a render runs`,
  );
}
console.log("visible walls: the helper is at module scope, so render3D can call it");

// ── Where a visible door sits across the picture (2026-09-03) ────────────────
// The prompt stated that a door exists and what style it is, never WHERE. Free
// while the door is the obvious unit, and not free otherwise.
//
// Session 2e71aae7: 3-wall under-existing, front wall 23ft in four equal 69in
// bays with the door in bay 1, camera off the far RIGHT end at x=36.3. In a
// 1280px composite those bays project to 59, 78, 108 and 159px — the door is
// the farthest and smallest thing in the frame, 4.6% of the image width, and
// the model kept drawing it mid-wall where the units are big.
//
// doorSpots() is pulled out of server.js and run for real, rather than mirrored
// here: it is the projection that has to be right, and a hand-copy of a
// projection is a second thing to get wrong.
{
  const fs = require("node:fs");
  // Normalised line endings: server.js is CRLF on this checkout, and the grab
  // below terminates on a bare "\n}\n" which never matches "\r\n}\r\n" — it
  // silently returns three lines and the eval throws "doorSpots is not defined".
  const src = fs
    .readFileSync(path.resolve(__dirname, "..", "server.js"), "utf8")
    .replace(/\r\n/g, "\n");
  const grab = (name) => {
    const i = src.indexOf(`function ${name}(`);
    return src.slice(i, src.indexOf("\n}\n", i) + 3);
  };
  const mod = { exports: {} };
  new Function(
    "projectPoint",
    "module",
    grab("doorSpots") + "\nmodule.exports = doorSpots;",
  )(pnp.projectPoint, mod);
  const doorSpots = mod.exports;
  doorSpotsFn = doorSpots;

  const capture = [
    [0.3733387662988967, 0.4172517552657974],
    [0.7242665496489469, 0.32698094282848544],
    [0.7270875125376128, 0.7662988966900702],
    [0.3716461885656971, 0.6649949849548646],
    [0.5138227181544633, 0.8415245737211635],
    [0.19731068204613839, 0.691073219658977],
  ];
  const base = { wallW_B: 10, wallW_C: 23, wallH: 8.333 };
  const l2 = console.log;
  console.log = () => {};
  const c2 = pnp.solveCameraThreeWallAutoFit(capture, { ...base }, 1280, 720);
  console.log = l2;
  const d2 = { ...base, ...(c2.fittedDims || {}) };
  const walls = [
    { wall_id: "A", units: [0, 0].map(() => ({ panel_type: "oper_tk", width_in: 60 })) },
    {
      wall_id: "B",
      units: [
        { panel_type: "door_t", width_in: 69 },
        ...[0, 0, 0].map(() => ({ panel_type: "oper_tk", width_in: 69 })),
      ],
    },
    { wall_id: "C", units: [0, 0].map(() => ({ panel_type: "oper_tk", width_in: 60 })) },
  ];
  const vis2 = visibleWalls("ABC", d2, c2);
  const spots = doorSpots(walls, "ABC", d2, c2, vis2, 1280, 720);

  assert.strictEqual(spots.length, 1, `one visible door, got ${JSON.stringify(spots)}`);
  assert.strictEqual(spots[0].wall, "B");
  assert.ok(
    spots[0].t < 0.2,
    `bay 1 of the front wall is at the FAR LEFT of the picture; got t=${spots[0].t}`,
  );
  // Camera is off the right end, so wall A (x=0) faces away and must not be
  // measured into the structure's extent — a hidden wall would stretch the
  // frame the door is placed in and drag t toward the middle.
  assert.ok(!vis2.includes("A"), `wall A should be hidden, got ${vis2}`);

  // A door in the LAST bay of the same wall must land at the other end. Same
  // camera, same wall — only the bay moves, so this catches a sign flip that
  // the single real case cannot.
  const flipped = [
    walls[0],
    {
      wall_id: "B",
      units: [
        ...[0, 0, 0].map(() => ({ panel_type: "oper_tk", width_in: 69 })),
        { panel_type: "door_t", width_in: 69 },
      ],
    },
    walls[2],
  ];
  const far = doorSpots(flipped, "ABC", d2, c2, vis2, 1280, 720);
  assert.ok(
    far[0].t > spots[0].t + 0.3,
    `bay 4 must read much further right than bay 1: ${spots[0].t} vs ${far[0].t}`,
  );
  // Nothing reported when the camera is missing — the prompt then says no
  // position rather than a wrong one.
  assert.deepStrictEqual(doorSpots(walls, "ABC", d2, {}, vis2, 1280, 720), []);
  log(
    `2e71aae7: door in bay 1 of 4 -> t=${spots[0].t.toFixed(3)} (far left), ` +
      `bay 4 would be t=${far[0].t.toFixed(3)}`,
  );
// ── The visible walls PARTITION the picture, so t implies the wall ───────────
// t is measured across the whole structure's projected extent, never per wall,
// which is what lets one positional phrase place a door without naming which
// wall it is on. That only works because from outside a rectangular footprint
// you can see at most two walls, they meet at one corner, and neither doubles
// back in image-x — so they tile the frame instead of overlapping.
//
// Worth pinning because the alternative was tempting: naming the wall ("on the
// front wall") adds a noun the model has to map onto the image, and every time
// this project has handed the model a noun it cannot verify, it drew one.
//
// Measured on 2e71aae7's camera (x=36.3, sees B+C): wall B owns t 0.00..0.47
// and wall C owns 0.47..1.00, with no overlap.
{
  const oper = (w) => ({ panel_type: "oper_tk", width_in: w });
  const door = (w) => ({ panel_type: "door_t", width_in: w });
  const room = (bWith, cWith) => [
    { wall_id: "A", units: [oper(60), oper(60)] },
    {
      wall_id: "B",
      units: [0, 1, 2, 3].map((i) => (i === bWith ? door(69) : oper(69))),
    },
    { wall_id: "C", units: [0, 1].map((i) => (i === cWith ? door(60) : oper(60))) },
  ];
  const tOf = (walls) => {
    const s = doorSpots(walls, "ABC", d2, c2, vis2, 1280, 720);
    assert.strictEqual(s.length, 1, `expected one visible door, got ${JSON.stringify(s)}`);
    return s[0];
  };
  // Every bay of the front wall, in order, must march left to right.
  const bBays = [0, 1, 2, 3].map((i) => tOf(room(i, null)));
  for (let i = 1; i < bBays.length; i++)
    assert.ok(
      bBays[i].t > bBays[i - 1].t,
      `front-wall bays must run left to right: ${bBays.map((b) => b.t.toFixed(3))}`,
    );
  // Every bay of the visible side wall likewise.
  const cBays = [0, 1].map((i) => tOf(room(null, i)));
  // ...and the side wall sits entirely to one side of the front wall. This is
  // the partition: no bay of C can land inside B's span, so "right of centre"
  // can only ever mean C here and never B.
  const bMax = Math.max(...bBays.map((b) => b.t));
  for (const c of cBays)
    assert.ok(
      c.t > bMax,
      `wall C must not overlap wall B in the picture: C t=${c.t.toFixed(3)} vs B max ${bMax.toFixed(3)}`,
    );
  for (const b of bBays) assert.strictEqual(b.wall, "B");
  for (const c of cBays) assert.strictEqual(c.wall, "C");
  // A door on the HIDDEN wall produces nothing at all — the visibility rule
  // above still applies, and a door nobody can see gets no clause.
  assert.deepStrictEqual(
    doorSpots(
      [
        { wall_id: "A", units: [door(60), oper(60)] },
        { wall_id: "B", units: [0, 1, 2, 3].map(() => oper(69)) },
        { wall_id: "C", units: [oper(60), oper(60)] },
      ],
      "ABC",
      d2,
      c2,
      vis2,
      1280,
      720,
    ),
    [],
    "a door on a hidden wall must not be placed",
  );
  log(
    `partition: wall B spans t ${bBays[0].t.toFixed(3)}..${bMax.toFixed(3)}, ` +
      `wall C spans ${Math.min(...cBays.map((c) => c.t)).toFixed(3)}..` +
      `${Math.max(...cBays.map((c) => c.t)).toFixed(3)} — no overlap, so the ` +
      `position implies the wall`,
  );
}
}

// ── Everything render3D returns must reach the caller ────────────────────────
// doorSpots was added to render3D's return object and to neither the route
// handler's destructure nor its res.json, both of which hand-listed their
// fields. The renderer computed the door's position correctly on every render
// and then dropped it: the backend saw no doorSpots, the position phrase
// degrades silently to the old wording, and the only symptom was a prompt
// identical to the one before the feature existed. Two restarts and an
// end-to-end harness that called the functions directly all missed it, because
// nothing in that path went through the route.
//
// The handler now passes the whole object through (`res.json(out)`), which
// removes the class. This pins that it stays that way.
{
  const fs = require("node:fs");
  const src = fs
    .readFileSync(path.resolve(__dirname, "..", "server.js"), "utf8")
    .replace(/\r\n/g, "\n");

  // The response must not re-list fields. An object literal in res.json is the
  // shape that goes stale; a bare identifier cannot.
  // Scoped to the RENDER handler: /health also answers with res.json({...}),
  // and a literal is perfectly fine there.
  const after = src.slice(src.lastIndexOf("await render3D("));
  const call = after.match(/res\.json\(([^)]*)\)/);
  assert.ok(call, "no res.json after the render call in server.js");
  assert.ok(
    /^[A-Za-z_$][\w$]*$/.test(call[1].trim()),
    `res.json must forward the whole result object, not a hand-listed literal — ` +
      `found res.json(${call[1].trim().slice(0, 60)})`,
  );

  // And the render must not be destructured into a fixed set on the way out
  // either, which is the other half of the same trap.
  assert.ok(
    !/\(\{[^}]*\}\s*=\s*await render3D\(/.test(src),
    "render3D's result must not be destructured into a fixed field list",
  );

  // Sanity: the fields the backend actually reads are still produced.
  for (const key of ["composite", "mask", "glassMask", "shadowMask", "combo", "fit",
                     "visibleWalls", "doorSpots"]) {
    assert.ok(
      new RegExp(`^\\s{6}${key}[:,]`, "m").test(src),
      `render3D no longer returns ${key}`,
    );
  }
}
console.log("render response: the whole result object is forwarded, nothing re-listed");

// ── The door's BAY ORDINAL ───────────────────────────────
// doorSpots reports index/bays as well as t. A region ("at the far left end")
// cannot separate bay 1 from bay 2, and on 2e71aae7 the model put the door in
// bay 2 -- which satisfies the region. An index can.
{
  const dims2 = { wallW_B: 10, wallW_C: 23, wallH: 8 };
  const cam3 = {
    position: { x: 36.3, y: 5.5, z: 30 },
    target: { x: 11.5, y: 4, z: 5 },
    up: { x: 0, y: 1, z: 0 },
    fovY: 55,
    solvedHeight: 8.7,
  };
  // 2e71aae7: four 69in bays on the front, two 60in on the visible side wall.
  const layout = (bDoor, cDoor) => [
    {
      wall_id: "B",
      units: Array.from({ length: 4 }, (_, i) => ({
        width_in: 69,
        panel_type: i === bDoor ? "door_t" : "oper_tk",
      })),
    },
    {
      wall_id: "C",
      units: Array.from({ length: 2 }, (_, i) => ({
        width_in: 60,
        panel_type: i === cDoor ? "door_t" : "oper_tk",
      })),
    },
  ];
  const spot = (b, c, vis = ["B", "C"]) =>
    doorSpotsFn(layout(b, c), "ABC", dims2, cam3, vis, 1280, 720)[0];

  // Six visible bays, counted from what is DRAWN and never from the config.
  assert.strictEqual(spot(0, -1).bays, 6);
  // The real case: the door IS bay 1, and the model kept putting it in bay 2.
  assert.strictEqual(spot(0, -1).index, 1);
  // Walking along the front wall walks the ordinal.
  assert.deepStrictEqual([0, 1, 2, 3].map((i) => spot(i, -1).index), [1, 2, 3, 4]);

  // THE ORDER IS THE PICTURE'S, NOT THE UNIT ARRAY'S. Wall C runs house -> front
  // corner, and from a camera out past that corner the FRONT end is image-left,
  // so C's units project in REVERSE: unit 0 is the rightmost bay in the frame.
  // Read the index off the array instead and both of these come out one lower,
  // which is a sentence pointing at the wrong bay of the building.
  assert.strictEqual(spot(-1, 0).index, 6, "C unit 0 is the rightmost bay");
  assert.strictEqual(spot(-1, 1).index, 5, "C unit 1 sits left of C unit 0");
  assert.ok(spot(-1, 1).t < spot(-1, 0).t, "t and index must agree");

  // t and the ordinal never disagree across the whole run.
  const all = [...[0, 1, 2, 3].map((i) => spot(i, -1)), ...[1, 0].map((i) => spot(-1, i))];
  for (let i = 1; i < all.length; i++) {
    assert.ok(all[i].t > all[i - 1].t, "t must rise with the ordinal");
    assert.strictEqual(all[i].index, all[i - 1].index + 1);
  }

  // A hidden wall contributes no bays, so the count is over what is on screen.
  assert.strictEqual(spot(0, -1, ["B"]).bays, 4);

  // RUNS: the grid, as counts either side of the outside corner. Four bays
  // before it and two after it, in IMAGE order.
  assert.deepStrictEqual(spot(0, -1).runs, [4, 2]);
  assert.deepStrictEqual(spot(-1, 0).runs, [4, 2], "same grid whichever bay is the door");
  // One visible wall is one run, and no corner to split on.
  assert.deepStrictEqual(spot(0, -1, ["B"]).runs, [4]);
  // The runs must sum to the bay count, or the two sentences contradict.
  const s6 = spot(0, -1);
  assert.strictEqual(s6.runs.reduce((a, b) => a + b, 0), s6.bays);

  // WIDTH -- the fact three rounds of prompt work never mentioned. Measured on
  // 2e71aae7: the model reproduced the WINDOWS at 51/56/71/96px against the
  // composite's 58/74/102/140, honouring the foreshortening exactly, and then
  // drew the door at 137px, the widest bay's width. It never failed to see the
  // grid; it overrode the door's width with a prior.
  //
  // widthRatio comes from PROJECTED EDGES, never from configured inches: every
  // bay on wall B is the same 69in, so an inch-based ratio would be 1.0 for all
  // four and the claim could never be made at all.
  const ratios = [0, 1, 2, 3].map((i) => spot(i, -1).widthRatio);
  assert.deepStrictEqual(
    ratios,
    [...ratios].sort((a, b) => a - b),
    `widthRatio must rise with distance, got ${ratios}`,
  );
  assert.strictEqual(ratios[3], 1, "the nearest bay IS the widest");
  assert.ok(ratios[0] < 0.55, `the farthest bay should be much narrower: ${ratios[0]}`);

  // `narrowest` marks the true minimum and nothing else. From this camera the
  // far end of wall C pips wall B's first bay (0.45 vs 0.46), so B's door must
  // NOT claim it -- a false "narrowest" would tell the model to shrink a door
  // that is drawn wide.
  const flags = [
    ...[0, 1, 2, 3].map((i) => spot(i, -1).narrowest),
    ...[0, 1].map((i) => spot(-1, i).narrowest),
  ];
  assert.strictEqual(
    flags.filter(Boolean).length,
    1,
    `exactly one bay is the narrowest, got ${flags}`,
  );
  assert.strictEqual(spot(-1, 0).narrowest, true, "C's far bay is the narrowest here");
  assert.strictEqual(spot(3, -1).narrowest, false, "the widest bay never claims it");

  // A TIE claims nothing. Photographed square-on, a flat wall has no
  // foreshortening at all and every bay projects the same width -- so there is
  // no narrowest bay and saying there is would point the model at nothing.
  {
    const flat = { wallW_B: 10, wallW_C: 23, wallH: 8 };
    const square = {
      position: { x: 11.5, y: 5.5, z: 34 },
      target: { x: 11.5, y: 4, z: 10 },
      up: { x: 0, y: 1, z: 0 },
      fovY: 55,
      solvedHeight: 8.5,
    };
    const oneWall = (d) => [
      {
        wall_id: "B",
        units: Array.from({ length: 4 }, (_, i) => ({
          width_in: 69,
          panel_type: i === d ? "door_t" : "oper_tk",
        })),
      },
    ];
    for (const d of [0, 1, 2, 3]) {
      const s = doorSpotsFn(oneWall(d), "B", flat, square, ["B"], 1280, 720)[0];
      assert.strictEqual(s.widthRatio, 1, "square-on: every bay is the same width");
      assert.strictEqual(
        s.narrowest,
        false,
        `no bay is narrowest when they all tie (door in bay ${d + 1})`,
      );
    }
  }

  // It has to SURVIVE the wire. A property hung off the array would be dropped
  // by JSON.stringify and the clause would degrade silently -- exactly how
  // doorSpots itself was lost when the response hand-listed its fields.
  const wire = JSON.parse(JSON.stringify(doorSpotsFn(layout(0, -1), "ABC", dims2, cam3, ["B", "C"], 1280, 720)));
  assert.deepStrictEqual(wire[0].runs, [4, 2], "runs must survive JSON");
}
console.log("doors: the bay ordinal is measured from the PICTURE, not the unit array");
