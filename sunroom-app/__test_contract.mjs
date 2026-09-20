// The Champion contract fill.
//   node __test_contract.mjs
//
// The contract is a flat SCAN (0 AcroForm fields, 0 extractable characters on
// all four pages), so nothing is filled by NAME: every mark is drawn at an
// absolute coordinate. Two things can go wrong and this covers both — the wrong
// boxes chosen, and a box chosen that has no coordinate behind it.
//
// fillContract is LIFTED out of the TypeScript and transpiled, not copied. A
// mirror cannot fail when the source changes: __test_pricing_labels.mjs was
// written that way and a mutation that broke a real rule came back MISSED,
// because the assertions were grading the hand copy.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const SRC = (f) =>
  readFileSync(new URL("./services/contract/" + f, import.meta.url), "utf8");

const ts = (await import("typescript")).default;
// contractFill.ts reads the MAP at runtime now — it derives the list of yes/no
// rows from it rather than keeping a second copy — so both files are transpiled
// to CommonJS and wired together through a tiny require shim. The real module
// graph, no mirrors.
const cjs = (f) =>
  ts.transpileModule(SRC(f), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;
const load = (f, deps = {}) => {
  const mod = { exports: {} };
  new Function("require", "module", "exports", cjs(f))(
    (name) => deps[name.replace(/^\.\//, "")] ?? {},
    mod,
    mod.exports,
  );
  return mod.exports;
};
const contractMap = load("contractMap.ts");
const contractFillMod = load("contractFill.ts", { contractMap });
const { fillContract, roofColourOf, roofThicknessOf } = contractFillMod;

const of = (input) => fillContract(input).checks;
const hasAll = (got, want, label) => {
  for (const w of want) assert.ok(got.includes(w), `${label}: missing ${w} (got ${got})`);
};
const hasNone = (got, avoid, label) => {
  for (const a of avoid) assert.ok(!got.includes(a), `${label}: must NOT cross ${a}`);
};

// ── THE case this started from (user, 2026-09-17) ───────────────────────────
{
  const got = of({
    wallSystem: "4_inch",
    roofStyle: "studio",
    roofOptionName: 'Roof 4" White Studio',
    wallTypeName: '4" White Single Pane',
    wallColor: "white",
  });
  hasAll(
    got,
    ["roof.studio.yes", "roof.studio.white", "roof.studio.4in"],
    "white studio 4in",
  );
  // And NOT the neighbours. Tan sits 28pt from White on the same row, so a
  // wrong pick is a plausible-looking contract with the wrong roof on it.
  hasNone(
    got,
    ["roof.studio.tan", "roof.studio.6in", "roof.studio.no", "roof.gable.yes"],
    "white studio 4in",
  );
}

// The same row, the other answers — the gable line is a different y.
hasAll(
  of({ roofStyle: "gable", roofOptionName: 'Roof 6" Tan Gable' }),
  ["roof.gable.yes", "roof.gable.tan", "roof.gable.6in"],
  "tan gable 6in",
);

// ── Product line ────────────────────────────────────────────────────────────
// The catalog's names match the form's rows word for word, which is what makes
// this one safe to derive: All-Season Room = the 6in row, 3-Season = 4in,
// Screen Room = 2in. A patio cover takes the roof-only row whatever its walls.
assert.ok(of({ wallSystem: "6_inch" }).includes("product.allseason6"));
assert.ok(of({ wallSystem: "4_inch" }).includes("product.threeseason4"));
assert.ok(of({ wallSystem: "2_inch" }).includes("product.screen2"));
assert.ok(
  of({ wallSystem: "4_inch", roofStyle: "roof_only" }).includes("product.roofonly"),
  "roof_only wins over the wall system",
);
// The form's "Converted Screen Room" row is a CONVERSION job we do not model.
for (const ws of ["2_inch", "4_inch", "6_inch"]) {
  assert.ok(!of({ wallSystem: ws }).includes("product.converted4"));
}

// ── Under the customer's existing roof: NO is a real answer ─────────────────
assert.ok(of({ roofStyle: "under_existing" }).includes("walls.underexisting.yes"));
for (const s of ["studio", "gable"]) {
  const got = of({ roofStyle: s });
  assert.ok(got.includes("walls.underexisting.no"), `${s} builds a new roof`);
  assert.ok(!got.includes("walls.underexisting.yes"));
}
// A patio cover carries its own roof, so the answer is NO -- it used to be
// left blank on the reasoning that the question does not apply, and every
// yes/no row is answered now (user, 2026-09-19).
assert.ok(of({ roofStyle: "roof_only" }).includes("walls.underexisting.no"));
assert.ok(!of({ roofStyle: "roof_only" }).includes("walls.underexisting.yes"));

// ── Wall colour ─────────────────────────────────────────────────────────────
for (const [c, box] of [
  ["white", "walls.color.white"],
  ["tan", "walls.color.tan"],
  ["bronze", "walls.color.bronze"],
]) {
  hasAll(of({ wallColor: c }), ["walls.color.yes", box], "wall colour " + c);
}
{
  const r = fillContract({ wallColor: null });
  assert.ok(!r.checks.includes("walls.color.yes"), "no colour, no tick");
  assert.ok(r.skipped.includes("wall colour"), "and it SAYS so");
}

// ── Glazing, off the base wall type's name ──────────────────────────────────
// The two rows are opposites: row 72 is single pane NON-insulated, row 80 is
// double pane INSULATED with Argon. SINGLE PANE IS A 3-SEASON-ONLY OPTION
// (user, 2026-09-19), and ALL-SEASON VINYL joins G1 on the insulated row --
// which is CLAUDE.md's open question here, answered.
assert.ok(of({ wallTypeName: '4" White Single Pane' }).includes("walls.singlepane.yes"));
for (const n of ['4" Tan/Bronze G1 Insulated', '6" White All-Season Vinyl', '6" Tan All-Season Vinyl']) {
  assert.ok(of({ wallTypeName: n }).includes("walls.g1.yes"), n + " is the G1 row");
  assert.ok(of({ wallTypeName: n }).includes("walls.singlepane.no"), n + " is not single pane");
}
// A 2in screen wall is neither -- it has no glass at all.
hasNone(
  of({ wallTypeName: '2" Screen Wall White' }),
  ["walls.singlepane.yes", "walls.g1.yes"],
  "screen wall",
);

// ── Kneewall skin: BOTH rows are the rep's now (user, 2026-09-19) ───────────
// The vinyl row used to be derived from kneewallSolidStyle. Left blank means
// neither .yes nor .no: it must not fall through to the default-NO pass, or
// the rep has to notice and undo an answer nobody asked the app for.
for (const s of ["vinyl", "panel", "hardieboard", null]) {
  hasNone(
    of({ kneewallSolidStyle: s }),
    [
      "walls.kneewall.vinyl.yes",
      "walls.kneewall.vinyl.no",
      "walls.kneewall.aluminum.yes",
      "walls.kneewall.aluminum.no",
    ],
    `kneewall skin rows stay blank for ${s}`,
  );
}

// ── Gable / wing infill ─────────────────────────────────────────────────────
// A GABLE carries its infill on the gable end, a STUDIO on its wings — the same
// rule scene.html gates its own drawing on.
{
  const g = of({ roofStyle: "gable", gables: [{ wall: "B", kind: "glass" }] });
  hasAll(g, ["roof.fixedglass.yes", "roof.fixedglass.gable"], "gable glass");
  assert.ok(!g.includes("roof.fixedglass.wing"));

  const s = of({ roofStyle: "studio", gables: [{ wall: "A", kind: "glass" }] });
  hasAll(s, ["roof.fixedglass.yes", "roof.fixedglass.wing"], "studio wing glass");
  assert.ok(!s.includes("roof.fixedglass.gable"));

  const solid = of({ roofStyle: "studio", gables: [{ wall: "A", kind: "solid" }] });
  assert.ok(solid.includes("roof.wingpanel.yes"), "a solid wing is a Wing Panel");
  assert.ok(!solid.includes("roof.fixedglass.yes"), "solid is not fixed GLASS");
}

// ── Doors, and the WALL each one is on ──────────────────────────────────────
{
  const got = of({ doors: [{ wall: "C", style: "storm" }] });
  hasAll(got, ["doors.storm.yes", "doors.storm.loc.c"], "storm on C");
  hasNone(got, ["doors.storm.loc.a", "doors.storm.loc.b", "doors.entry.yes"], "storm on C");

  // The form pairs storm and screen on ONE row.
  assert.ok(of({ doors: [{ wall: "A", style: "screen" }] }).includes("doors.storm.yes"));

  const two = of({
    doors: [
      { wall: "A", style: "entry" },
      { wall: "B", style: "entry" },
    ],
  });
  hasAll(two, ["doors.entry.yes", "doors.entry.loc.a", "doors.entry.loc.b"], "two entries");
  assert.ok(!two.includes("doors.entry.loc.c"));

  // A SLIDING door is glass in the wall, not a specialized door.
  hasNone(
    of({ doors: [{ wall: "B", style: "sliding" }] }),
    ["doors.storm.yes", "doors.entry.yes"],
    "sliding",
  );
  // A french door has no row on this form, and says so rather than guessing.
  const fr = fillContract({ doors: [{ wall: "B", style: "french" }] });
  assert.ok(
    fr.skipped.some((s) => /french/i.test(s)),
    "a french door must be reported, not silently dropped",
  );
}

// ── Catalog options that map to one row each ────────────────────────────────
const byOption = (name) => of({ selectedOptionNames: [name] });
assert.ok(byOption("Gutter and Downspout (gables have two)").includes("roof.gutter.yes"));
// SHINGLES AND ROLLED ROOFING ARE MANUAL (user, 2026-09-19), and the old
// assertion is worth keeping as the reason: it required that "Architectural
// Shingle for HOUSE ROOF - Close Match Color" cross the SUNROOM's shingles
// row. /shingle/i also matched "Sky Light Fixed 22x46 (min pitch 3x12 shingle
// roof)", so buying a skylight answered a roofing question.
hasNone(
  byOption("Architectural Shingle for House Roof - Close Match Color"),
  ["roof.shingles.yes", "roof.shingles.no"],
  "house-roof shingles are not the sunroom's roofing row",
);
hasNone(byOption("Rolled Roofing"), ["roof.rolled.yes", "roof.rolled.no"], "rolled is manual");
assert.ok(byOption("Cap Existing Posts (underbuilds)").includes("walls.cappost.yes"));
assert.ok(byOption("Base Electrical Package").includes("other.electrical.yes"));
hasNone(
  byOption("Additional Ceiling Fan (customer to supply fan)"),
  ["other.ceilingfan.yes", "other.ceilingfan.no"],
  "the ceiling-fan row is the rep's now",
);
assert.ok(
  byOption("PTCAC 14,000 BTU Including Electric Hook-Up").includes("other.heatcool.yes"),
);
// "Studio or gable over-build tie-in" and nothing else (user, 2026-09-19).
// /tie-?in/i used to catch all three of these.
assert.ok(
  byOption("Studio or Gable Over-Build Tie-In (includes cut-off of overhang)")
    .includes("roof.tiein.yes"),
);
for (const other of [
  "Gable and Studio Flat Wall Tie-In (does NOT include cut-off of overhangs)",
  "Cricket (multi-level roof tie in)",
]) {
  assert.ok(
    byOption(other).includes("roof.tiein.no"),
    `${other} is not the over-build row`,
  );
}
assert.ok(byOption("Demo Wood Deck (includes disposal)").includes("floor.tearout.yes"));
assert.ok(byOption('Bust out old 4" Slab (includes haul away)').includes("floor.tearout.yes"));
// "Footer for existing slab" is MANUAL now (user, 2026-09-19): it used to be
// derived from this option and is left entirely blank, .no included.
hasNone(
  byOption('Footers 12" Width with Existing Slab'),
  ["floor.footer.existing.yes", "floor.footer.existing.no"],
  "footer row is the rep's",
);
// Skylights: the catalog's "Fixed" is the form's "Non-Vented".
{
  const v = byOption("Sky Light Vented 22x46 (min pitch 3x12 shingle roof)");
  hasAll(v, ["roof.skylight.yes", "roof.skylight.vented"], "vented skylight");
  assert.ok(!v.includes("roof.skylight.nonvented"));
  const f = byOption("Sky Light Fixed 22x46 (min pitch 3x12 shingle roof)");
  hasAll(f, ["roof.skylight.yes", "roof.skylight.nonvented"], "fixed skylight");
  assert.ok(!f.includes("roof.skylight.vented"));
}
// An EMPTY quote crosses none of them.
hasNone(
  of({ selectedOptionNames: [] }),
  [
    "roof.gutter.yes",
    "roof.skylight.yes",
    "walls.cappost.yes",
    "floor.tearout.yes",
    "other.electrical.yes",
  ],
  "no options",
);

// ── THE ROOF BLOCK'S OWN LINES (user, 2026-09-19) ──────────────────────────
{
  // Number of pieces is PANES, totalled across every wall that carries glass
  // -- "even studio, if there is two walls that both have wings, it should be
  // the total number of panes between the two walls".
  const twoWings = fillContract({
    roofStyle: "studio",
    gables: [
      { wall: "A", kind: "glass", count: 3 },
      { wall: "C", kind: "glass", count: 4 },
    ],
  });
  assert.strictEqual(twoWings.texts["roof.fixedglass.pieces"], "7");
  hasAll(
    twoWings.checks,
    ["roof.fixedglass.yes", "roof.fixedglass.wing"],
    "a studio's infill is on its WINGS",
  );
  assert.ok(!twoWings.checks.includes("roof.fixedglass.gable"));

  // A gable roof crosses the other box, off the roof SHAPE not the wall.
  const gab = fillContract({
    roofStyle: "gable",
    gables: [{ wall: "B", kind: "glass", count: 6 }],
  });
  hasAll(gab.checks, ["roof.fixedglass.yes", "roof.fixedglass.gable"], "gable infill");
  assert.strictEqual(gab.texts["roof.fixedglass.pieces"], "6");

  // A SOLID panel is the wing-panel row, and contributes no pieces.
  const solid = fillContract({
    roofStyle: "studio",
    gables: [{ wall: "A", kind: "solid", count: 2 }],
  });
  assert.ok(solid.checks.includes("roof.wingpanel.yes"));
  assert.ok(solid.checks.includes("roof.fixedglass.no"));
  assert.ok(!("roof.fixedglass.pieces" in solid.texts), "a solid panel is not glass panes");

  // A count nobody filled in is SAID, not written as a zero.
  const noCount = fillContract({
    roofStyle: "gable",
    gables: [{ wall: "B", kind: "glass" }],
  });
  assert.ok(!("roof.fixedglass.pieces" in noCount.texts));
  assert.ok(noCount.skipped.some((x) => /number of pieces/i.test(x)));
}

{
  // Skylight QUANTITY, off the priced rows, and BOTH kinds add up: the form
  // has one qty line under a row that carries both boxes.
  const two = fillContract({
    selectedOptionNames: [
      "Sky Light Fixed 22x46 (min pitch 3x12 shingle roof)",
      "Sky Light Vented 22x46 (min pitch 3x12 shingle roof)",
    ],
    lineItems: [
      { name: "Sky Light Fixed 22x46 (min pitch 3x12 shingle roof)", qty: "2" },
      { name: "Sky Light Vented 22x46 (min pitch 3x12 shingle roof)", qty: "1" },
    ],
  });
  hasAll(
    two.checks,
    ["roof.skylight.yes", "roof.skylight.vented", "roof.skylight.nonvented"],
    "both kinds of skylight",
  );
  assert.strictEqual(two.texts["roof.skylight.qty"], "3");
  // No priced row -> no quantity invented.
  const noQty = fillContract({
    selectedOptionNames: ["Sky Light Fixed 22x46 (min pitch 3x12 shingle roof)"],
  });
  assert.ok(!("roof.skylight.qty" in noQty.texts));
}

{
  // A 3-SEASON OR ALL-SEASON ROOM IS ALWAYS WIRED (user), with nothing on the
  // quote saying so. A screen room still answers off the priced option.
  for (const sys of ["4_inch", "6_inch"]) {
    assert.ok(
      fillContract({ wallSystem: sys }).checks.includes("other.electrical.yes"),
      `${sys} is always yes`,
    );
  }
  assert.ok(fillContract({ wallSystem: "2_inch" }).checks.includes("other.electrical.no"));
  assert.ok(
    fillContract({
      wallSystem: "2_inch",
      selectedOptionNames: ["Base Electrical Package"],
    }).checks.includes("other.electrical.yes"),
    "a screen room that buys the package still gets yes",
  );
  // The socket and switch counts are the rep's: the catalog prices one
  // package and never says how many of either it holds.
  const wired = fillContract({ wallSystem: "4_inch" });
  assert.ok(!("other.electrical.sockets" in wired.texts));
  assert.ok(!("other.electrical.switches" in wired.texts));
}

{
  // The three lines under the roof block.
  const r = fillContract({
    wallHeightsIn: { A: "96", B: "96", C: "96" },
    mountHeightIn: "138",
  });
  assert.strictEqual(r.texts["roof.slope"], "8", "one height, written once");
  assert.strictEqual(r.texts["roof.mountheight"], "11.5");
  // The form PRINTS "days" after this blank, so the value is the number.
  assert.strictEqual(r.texts["roof.customglassdays"], "8-20");
  assert.ok(
    !/days/i.test(String(r.texts["roof.customglassdays"])),
    "the form already says 'days'",
  );
  // Two different wall heights write BOTH rather than picking one.
  const mixed = fillContract({ wallHeightsIn: { A: "96", B: "108" } });
  assert.strictEqual(mixed.texts["roof.slope"], "8 / 9");
  // Nothing measured yet, nothing written.
  assert.ok(!("roof.slope" in fillContract({}).texts));
  assert.ok(!("roof.mountheight" in fillContract({}).texts));
}

{
  // The rows the rep took back are BLANK, .no included, and the lines beside
  // them are never written.
  const dense = fillContract({
    wallSystem: "4_inch",
    roofStyle: "studio",
    selectedOptionNames: [
      "Architectural Shingle for House Roof - Close Match Color",
      "Rolled Roofing",
      "Additional Ceiling Fan (customer to supply fan)",
      "Bead Board, Soffit or Vinyl Siding",
    ],
  });
  for (const row of [
    "roof.shingles",
    "roof.rolled",
    "roof.ceilingbead",
    "other.additionaldevices",
    "other.ceilingfan",
  ]) {
    hasNone(dense.checks, [row + ".yes", row + ".no"], row + " is the rep's");
  }
  for (const line of [
    "roof.ceilingbead.style",
    "other.additionaldevices.what",
    "other.ceilingfan.what",
    "other.heatcool.what",
  ]) {
    assert.ok(!(line in dense.texts), line + " is the rep's");
  }
  // ...and the three Attaches-to-house boxes are never crossed by anything.
  for (const box of [
    "roof.attaches.wallmount",
    "roof.attaches.overbuild",
    "roof.attaches.soffitcutback",
  ]) {
    assert.ok(!dense.checks.includes(box), box + " is manual");
  }
}

// ── ANYTHING NOT YES IS NO (user, 2026-09-19) ───────────────────────────────
// Most rows on page 1 carry both a YES and a NO box, and the rep was filling
// every NO in by hand. A row the app DECIDED is now answered either way; a row
// it has no data for stays blank, which is the line between deriving and
// guessing that this whole file is built on.
{
  // An empty quote answers NO to every catalog-option row, rather than leaving
  // eleven blanks for the rep to work through.
  const none = of({ selectedOptionNames: [], doors: [], gables: [] });
  hasAll(
    none,
    [
      "roof.gutter.no",
      "roof.skylight.no",
      "roof.tiein.no",
      "walls.cappost.no",
      "floor.tearout.no",
      "other.heatcool.no",
      "doors.storm.no",
      "doors.entry.no",
      "roof.fixedglass.no",
      "roof.wingpanel.no",
    ],
    "nothing selected",
  );

  // A row is never answered BOTH ways. That would be a contract with two marks
  // on one question, which is worse than either answer alone.
  const rows = (checks) => {
    const seen = new Map();
    for (const c of checks) {
      const m = /^(.*)\.(yes|no)$/.exec(c);
      if (!m) continue;
      assert.ok(!seen.has(m[1]), `${m[1]} answered twice: ${checks}`);
      seen.set(m[1], m[2]);
    }
    return seen;
  };
  rows(none);
  rows(
    of({
      wallSystem: "4_inch",
      roofStyle: "studio",
      wallTypeName: '4" White G1 Insulated',
      wallColor: "white",
      kneewallSolidStyle: "vinyl",
      selectedOptionNames: ["Gutter and Downspout", "Base Electrical Package"],
      doors: [{ wall: "B", style: "storm" }],
      gables: [{ wall: "A", kind: "glass" }],
    }),
  );

  // Picking one roof style answers the other row NO, and a room under the
  // customer's existing roof is neither a studio nor a gable.
  hasAll(of({ roofStyle: "studio" }), ["roof.studio.yes", "roof.gable.no"], "studio");
  hasAll(of({ roofStyle: "gable" }), ["roof.gable.yes", "roof.studio.no"], "gable");
  hasAll(
    of({ roofStyle: "under_existing" }),
    ["roof.studio.no", "roof.gable.no", "walls.underexisting.yes"],
    "under existing",
  );

  // Naming one glazing answers the other.
  hasAll(
    of({ wallTypeName: '4" White G1 Insulated' }),
    ["walls.g1.yes", "walls.singlepane.no"],
    "G1 glass",
  );
  hasAll(
    of({ wallTypeName: '4" White Single Pane' }),
    ["walls.singlepane.yes", "walls.g1.no"],
    "single pane",
  );

}

// ── EVERY YES/NO ROW IS ANSWERED, EXCEPT THE ONES THE REP OWNS ────────────
// The rep was ticking the leftover NOs by hand on every contract, so a row
// nothing derives is not a row to leave empty (user, 2026-09-19).
//
// MANUAL_ROWS is the exception, added the same day: nine rows where the app
// has no business having an opinion, and where a default NO is not a helpful
// default but a wrong answer the rep has to notice and undo. Read off the
// real Set rather than listed again here -- a second copy is how the two
// drift, and the whole point is that these two lists partition the form.
{
  const ROWS = Object.keys(contractMap.CHECKBOXES)
    .filter((id) => id.endsWith(".yes"))
    .map((id) => id.slice(0, -4))
    .filter((row) => row + ".no" in contractMap.CHECKBOXES);
  assert.ok(ROWS.length >= 40, `expected the whole form, got ${ROWS.length} rows`);
  const MANUAL = contractFillMod.MANUAL_ROWS;
  assert.ok(MANUAL.size > 0, "MANUAL_ROWS must be exported and non-empty");
  // The two lists PARTITION the form: every manual row is a real row, and
  // there is at least one of each kind, or this check proves nothing.
  for (const m of MANUAL) assert.ok(ROWS.includes(m), `${m} is not a form row`);
  assert.ok(ROWS.some((r) => !MANUAL.has(r)), "everything cannot be manual");

  const INPUTS = [
    {},
    { selectedOptionNames: [], doors: [], gables: [] },
    {
      wallSystem: "4_inch",
      roofStyle: "studio",
      wallTypeName: '4" White G1 Insulated',
      wallColor: "white",
      roofOptionName: 'Roof 4" White Studio',
      kneewallSolidStyle: "vinyl",
      selectedOptionNames: ["Gutter and Downspout", "Rolled Roofing"],
      doors: [{ wall: "B", style: "storm" }],
      gables: [{ wall: "A", kind: "glass" }],
    },
    { roofStyle: "roof_only", roofOnlySubStyle: "gable" },
    { roofStyle: "under_existing", wallSystem: "6_inch" },
    { wallSystem: "2_inch", roofStyle: "studio", doors: [{ wall: "C", style: "screen" }] },
  ];

  for (const input of INPUTS) {
    const checks = fillContract(input).checks;
    const label = JSON.stringify(input).slice(0, 60);
    const seen = new Map();
    for (const c of checks) {
      const m = /^(.*)\.(yes|no)$/.exec(c);
      if (!m) continue;
      // A row answered BOTH ways is a contract with two marks on one question,
      // which is worse than either answer alone.
      assert.ok(!seen.has(m[1]), `${label}: ${m[1]} answered twice`);
      seen.set(m[1], m[2]);
    }
    for (const row of ROWS) {
      if (MANUAL.has(row)) {
        // Blank means BLANK: neither box. A manual row that falls through to
        // the default NO is the bug this exception exists to prevent.
        assert.ok(!seen.has(row), `${label}: ${row} is manual, must stay blank`);
      } else {
        assert.ok(seen.has(row), `${label}: ${row} left blank`);
      }
    }
  }
}

// ── EVERY MARK IS NAMED (user, 2026-09-19) ────────────────────────────────
// The review screen is the PAGE now, so every coordinate is reachable by
// construction -- it draws a target for each entry in the map. What
// contractRows still owns is the WORDS: the page is an image, so a screen
// reader gets nothing from it at all, and the label on each target comes from
// this list. A coordinate with no row is an unlabelled control, and a row with
// no coordinate is a label for a mark that does not exist.
{
  const rows = load("contractRows.ts", { contractMap });
  const { checks, texts } = rows.reviewableIds();
  const dup = (xs) => xs.filter((x, i) => xs.indexOf(x) !== i);
  assert.deepStrictEqual(dup(checks), [], "a box is offered twice");
  assert.deepStrictEqual(dup(texts), [], "a line is offered twice");

  for (const id of Object.keys(contractMap.CHECKBOXES)) {
    assert.ok(checks.includes(id), `checkbox ${id} has no label`);
  }
  for (const id of Object.keys(contractMap.TEXT_FIELDS)) {
    assert.ok(texts.includes(id), `text field ${id} has no label`);
  }
  // ...and the other way: a label for a mark that does not exist is a row the
  // rep was promised and cannot find on the page.
  for (const id of checks) {
    assert.ok(id in contractMap.CHECKBOXES, `label for unmapped box ${id}`);
  }
  for (const id of texts) {
    assert.ok(id in contractMap.TEXT_FIELDS, `label for unmapped line ${id}`);
  }
}

// ── TWO TAP TARGETS MAY NEVER OVERLAP (user, 2026-09-19) ───────────────────
// The review screen lays a TARGET_W x TARGET_H region over each box on the
// page image. Two of them overlapping means one box can never be crossed:
// whichever view happens to paint last wins the touch and the other is simply
// dead, with nothing on screen to say so. The sizes are a measurement of how
// tightly this form packs its rows, so they are re-measured here rather than
// trusted -- add one coordinate near an existing one and the constant in
// contractMap can quietly stop being true.
{
  const { CHECKBOXES, TEXT_FIELDS, PAGE, TARGET_W, TARGET_H } = contractMap;
  const boxes = Object.entries(CHECKBOXES);
  assert.ok(TARGET_W > 0 && TARGET_H > 0, "tap targets must have a size");

  let tightestX = Infinity;
  let tightestY = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const [idA, a] = boxes[i];
      const [idB, b] = boxes[j];
      if (a.page !== b.page) continue;
      const dx = Math.abs(a.x - b.x);
      const dy = Math.abs(a.y - b.y);
      assert.ok(
        dx >= TARGET_W || dy >= TARGET_H,
        `tap targets overlap: ${idA} and ${idB} are ${dx}pt x ${dy}pt apart, ` +
          `inside ${TARGET_W} x ${TARGET_H}`,
      );
      // How close the form ever gets in each direction, given the other axis
      // is already inside the target. That is the real ceiling on each size.
      if (dy < TARGET_H) tightestX = Math.min(tightestX, dx);
      if (dx < TARGET_W) tightestY = Math.min(tightestY, dy);
    }
  }
  // Printed, because the number is the whole argument for the constants and a
  // future reader should not have to re-derive it.
  console.log(
    `   tap targets ${TARGET_W} x ${TARGET_H}pt; form allows up to ` +
      `${tightestX} x ${tightestY}pt`,
  );

  // Everything has to be ON the page. A coordinate off it draws a mark into
  // the margin on export and puts a control the rep cannot see on the screen.
  for (const [id, b] of boxes) {
    assert.strictEqual(b.page, 0, `${id}: the review screen only shows page 1`);
    assert.ok(
      b.x - TARGET_W / 2 >= 0 && b.x + TARGET_W / 2 <= PAGE.w,
      `${id}: tap target runs off the page horizontally`,
    );
    assert.ok(
      b.y - TARGET_H / 2 >= 0 && b.y + TARGET_H / 2 <= PAGE.h,
      `${id}: tap target runs off the page vertically`,
    );
  }
  for (const [id, f] of Object.entries(TEXT_FIELDS)) {
    assert.strictEqual(f.page, 0, `${id}: the review screen only shows page 1`);
    // 15pt is the narrowest blank this form actually prints --
    // "Wall switch(es)" gets 20pt of rule and the box sits inside it. A
    // floor is still worth having: a missing or zero width renders a
    // caret-less sliver the rep cannot tap.
    assert.ok(typeof f.w === "number" && f.w >= 15, `${id}: no usable line width`);
    assert.ok(f.x + f.w <= PAGE.w, `${id}: the line runs off the page`);
    assert.ok(f.y > 0 && f.y < PAGE.h, `${id}: the line is off the page`);
  }
}

// ── THE MANUAL LISTS POINT AT REAL BOXES ──────────────────────────────────
// Both are what the review screen paints RED until the rep answers them
// (user, 2026-09-20), so an id that matches no coordinate is a gap that can
// never be highlighted and never be closed -- it would just be missing.
{
  const rows = [...contractFillMod.MANUAL_ROWS];
  for (const row of rows) {
    assert.ok(
      row + ".yes" in contractMap.CHECKBOXES && row + ".no" in contractMap.CHECKBOXES,
      `MANUAL_ROWS has ${row}, which is not a yes/no pair on the form`,
    );
  }
  const groups = contractFillMod.MANUAL_GROUPS;
  assert.ok(Array.isArray(groups) && groups.length, "MANUAL_GROUPS must be exported");
  for (const group of groups) {
    assert.ok(group.length >= 2, "a pick-one group needs something to pick between");
    for (const id of group) {
      assert.ok(id in contractMap.CHECKBOXES, `MANUAL_GROUPS has unmapped ${id}`);
      // A GROUP member must not also be half of a yes/no row: it would be
      // highlighted by two different rules that disagree about what answers it.
      assert.ok(!/.(yes|no)$/.test(id), `${id} is a yes/no box, not a plain one`);
    }
  }
  // ...and nothing the rules actually derive may sit in either list, or the
  // screen would paint a row red that the app has already answered.
  const derived = new Set(fillContract({
    wallSystem: "4_inch",
    roofStyle: "studio",
    selectedOptionNames: ["Gutter and Downspout (gables have two)"],
  }).checks);
  for (const row of rows) {
    assert.ok(!derived.has(row + ".yes") && !derived.has(row + ".no"),
      `${row} is in MANUAL_ROWS and still derived`);
  }
  for (const group of groups) {
    for (const id of group) assert.ok(!derived.has(id), `${id} is manual and still derived`);
  }
}

// ── EVERY COORDINATE LANDS ON A BOX THE DETECTOR FOUND ────────────────────
// contractMap's header claims "NOTHING IS GUESSED IN HERE" -- every entry came
// out of contract_boxes.py. Nothing checked it, and a coordinate is added by
// reading a number off an overlay and pasting it, which is exactly the step
// that mistypes. Found by mutation: shifting a box 10pt sideways passed every
// other check in this file, because it still did not overlap a neighbour.
//
// The fixture is the detector's own output for the contract the app embeds.
// Regenerate it with contract_boxes.py whenever Champion reissues the form,
// in the same pass as the map itself.
{
  const detected = JSON.parse(
    readFileSync(new URL("./__fixtures_contract_boxes.json", import.meta.url), "utf8"),
  );
  // Half a box plus a hair: a mark drawn further out than this is not on the
  // box any more, and the X is only 6.2pt across.
  const NEAR = 1.5;
  let worst = 0;
  for (const [id, m] of Object.entries(contractMap.CHECKBOXES)) {
    const hit = detected.find(
      (b) => b.page === m.page && Math.abs(b.x - m.x) <= NEAR && Math.abs(b.y - m.y) <= NEAR,
    );
    assert.ok(hit, `${id} at ${m.x},${m.y} is not on any box the detector found`);
    worst = Math.max(worst, Math.abs(hit.x - m.x), Math.abs(hit.y - m.y));
  }
  console.log(
    `   all ${Object.keys(contractMap.CHECKBOXES).length} boxes are detector-derived` +
      ` (worst offset ${worst.toFixed(2)}pt)`,
  );
}

// ── THE PAGE IMAGE AND THE FORM ARE THE SAME REVISION ──────────────────────
// The screen draws a picture of page 1 and lays the coordinates over it. If
// the picture is from a different revision of the contract than the map, every
// target is subtly in the wrong place and the screen looks completely normal.
// One generator writes both files and stamps both with the same sha; this is
// what makes that guarantee checkable. CLAUDE.md already records the failure
// it prevents: "re-run BOTH generators together if Champion reissues the form".
{
  const sha = (f, name) => {
    const m = new RegExp(name + '\\s*=\\s*"([0-9a-f]+)"').exec(SRC(f));
    assert.ok(m, `${f}: no ${name}`);
    return m[1];
  };
  assert.strictEqual(
    sha("contractPage.ts", "CONTRACT_PAGE_SHA"),
    sha("contractPdf.ts", "CONTRACT_SHA"),
    "the page image and the contract are different revisions of the form",
  );
  // ...and the image really is the page the coordinates describe.
  const px = /CONTRACT_PAGE_PX = \{ w: (\d+), h: (\d+) \}/.exec(SRC("contractPage.ts"));
  assert.ok(px, "contractPage.ts: no CONTRACT_PAGE_PX");
  const ratio = Number(px[1]) / Number(px[2]);
  const want = contractMap.PAGE.w / contractMap.PAGE.h;
  assert.ok(
    Math.abs(ratio - want) < 0.002,
    `page image is ${px[1]}x${px[2]}, not the shape of a ${contractMap.PAGE.w}x${contractMap.PAGE.h}pt page`,
  );
}

// ── THE CHAMPION REP IS WHO DID THE SESSION ───────────────────────────────
// user, 2026-09-19: "the champion rep shouldn't be pulled from who's
// currently logged in, its who the session belongs to and who did the
// session". It WAS the signed-in account outright, so an admin reviewing a
// rep's design printed their own name on that customer's contract -- and the
// comment at the call site said so in as many words, which is what makes this
// worth a test rather than a fix.
{
  const { repNameFor } = contractFillMod;
  const me = { userId: "rep-1", displayName: "Foster Nelson" };

  // 1. The row's stored name WINS, even for the rep who is looking at it.
  //    It is a record of who did the session, so it also survives a rename.
  assert.strictEqual(
    repNameFor({ salesperson_id: "rep-2", salesperson_name: "Kevin Nelson" }, me),
    "Kevin Nelson",
  );
  assert.strictEqual(
    repNameFor({ salesperson_id: "rep-1", salesperson_name: "Foster N. Nelson" }, me),
    "Foster N. Nelson",
    "a stored name is the record, even on my own session",
  );

  // 2. No stored name and it IS mine -> me. Every design saved before this
  //    shipped, and every brand-new one that has no row yet.
  assert.strictEqual(repNameFor({ salesperson_id: "rep-1" }, me), "Foster Nelson");
  assert.strictEqual(repNameFor(null, me), "Foster Nelson", "an unsaved design is mine");
  assert.strictEqual(repNameFor({}, me), "Foster Nelson", "a row with no owner is mine");

  // 3. Someone ELSE'S session with no stored name is BLANK. This is the bug:
  //    it used to answer "Foster Nelson" here.
  assert.strictEqual(
    repNameFor({ salesperson_id: "rep-2" }, me),
    null,
    "an admin must not put their own name on another rep's contract",
  );
  assert.strictEqual(
    repNameFor({ salesperson_id: "rep-2", salesperson_name: "   " }, me),
    null,
    "a blank stored name is not a name",
  );

  // Signed out, or an account with no display name at all: still blank, never
  // the email. A gmail address on the Champion Rep line is worse than a gap.
  assert.strictEqual(repNameFor({ salesperson_id: "rep-1" }, {}), null);

  // ...and the whole way through fillContract, which is what actually ships.
  const other = fillContract({
    customerName: "Jane Doe",
    repName: repNameFor({ salesperson_id: "rep-2" }, me),
  });
  assert.ok(!("header.rep" in other.texts), "another rep's contract carries no name");
  assert.ok(other.skipped.some((x) => /Champion Rep/.test(x)), "and it SAYS so");

  const ours = fillContract({
    customerName: "Jane Doe",
    repName: repNameFor({ salesperson_id: "rep-2", salesperson_name: "Kevin Nelson" }, me),
  });
  assert.strictEqual(ours.texts["header.rep"], "Kevin Nelson");
}

// ── NOTHING READS THE SIGNED-IN NAME DIRECTLY ─────────────────────────────
// The fix is one call at one site, so the way it comes back is a second call
// site added later that reaches for `displayName` again. Read the screen as
// text: every use of it on the way to a contract must go through repNameFor.
{
  const quote = readFileSync(new URL("./app/quote.tsx", import.meta.url), "utf8");
  const repLine = quote.match(/^\s*repName:.*$/gm) ?? [];
  assert.ok(repLine.length > 0, "quote.tsx no longer passes repName at all");
  for (const line of repLine) {
    assert.ok(
      /repNameFor\(/.test(line),
      `quote.tsx passes repName without repNameFor: ${line.trim()}`,
    );
  }
}

// ── THE HEADER BLOCK ───────────────────────────────────────────────────────
// Name, email and phone are the app's; address, city, state, zip and the
// estimate date are the rep's and must stay empty (user, 2026-09-19).
{
  const r = fillContract({
    customerName: "Jane Doe",
    customerEmail: "jane@example.com",
    customerPhone: "(555) 555-1234",
    repName: "Foster Nelson",
  });
  assert.strictEqual(r.texts["header.to"], "Jane Doe");
  assert.strictEqual(r.texts["header.email"], "jane@example.com");
  assert.strictEqual(r.texts["header.rep"], "Foster Nelson");
  // ONE number fills BOTH boxes: the app asks for one phone, so writing it in
  // one and leaving the other blank would imply it knows which kind it is.
  assert.strictEqual(r.texts["header.homephone"], "(555) 555-1234");
  assert.strictEqual(r.texts["header.cellphone"], "(555) 555-1234");
  // THE ESTIMATE DATE IS TODAY (user, 2026-09-19). Passed in here so the
  // assertion is a fixed string rather than a re-implementation of the
  // formatter, which would pass against its own bug.
  const dated = fillContract({ today: new Date(2026, 8, 19) });
  assert.strictEqual(dated.texts["header.estimatedate"], "09/19/2026");
  // Zero-padded, and LOCAL time: toISOString is UTC and an evening
  // appointment would file the contract under tomorrow.
  assert.strictEqual(
    fillContract({ today: new Date(2027, 0, 5, 23, 30) }).texts["header.estimatedate"],
    "01/05/2027",
  );
  // ...and production passes no date at all and still gets one.
  assert.ok(
    /^\d{2}\/\d{2}\/\d{4}$/.test(String(fillContract({}).texts["header.estimatedate"])),
    "the estimate date must fill itself",
  );
  for (const k of ["header.address", "header.city", "header.state", "header.zip"]) {
    assert.ok(!(k in r.texts), `${k} is the rep's and must stay blank`);
  }
  // No display name on the account is SAID, not silently blank -- the rep
  // would not otherwise know why their own name is missing.
  const anon = fillContract({});
  assert.ok(!("header.rep" in anon.texts));
  assert.ok(anon.skipped.some((x) => /Champion Rep/.test(x)));
}

// ── A x B x C BESIDE THE PRODUCT ROW THAT GOT CROSSED ──────────────────────
{
  // Widths are INCHES in, feet on the form.
  const r = fillContract({
    wallSystem: "4_inch",
    wallWidthsIn: { A: "144", B: "240", C: "144" },
  });
  assert.strictEqual(r.texts["product.threeseason4.a"], "12");
  assert.strictEqual(r.texts["product.threeseason4.b"], "20");
  assert.strictEqual(r.texts["product.threeseason4.c"], "12");
  // ...and NOT on any other product's lines. Each row carries its own set.
  assert.ok(!("product.allseason6.a" in r.texts));
  assert.ok(!("product.screen2.a" in r.texts));

  // ONLY THE WALLS THAT EXIST (user): a 2-wall BC room fills B and C and
  // leaves A empty rather than shuffling them along.
  const bc = fillContract({ wallSystem: "6_inch", wallWidthsIn: { B: "240", C: "144" } });
  assert.ok(!("product.allseason6.a" in bc.texts), "wall A does not exist");
  assert.strictEqual(bc.texts["product.allseason6.b"], "20");
  assert.strictEqual(bc.texts["product.allseason6.c"], "12");

  // A cover has no walls at all; its row asks Width and Projection.
  const cover = fillContract({
    roofStyle: "roof_only",
    roofOnlyWidthIn: "240",
    roofOnlyDepthIn: "144",
  });
  assert.strictEqual(cover.texts["product.roofonly.width"], "20");
  assert.strictEqual(cover.texts["product.roofonly.projection"], "12");
}

// ── TEAR OUT: WHICH of them (CLAUDE.md's by-hand question 7, answered) ─────
{
  const sub = (name) => fillContract({ selectedOptionNames: [name] }).checks;
  const pairs = [
    ["Demo Wood Deck (includes disposal)", "floor.tearout.deck"],
    ["Demo Aluminum Roof (includes disposal)", "floor.tearout.roof"],
    ["Demo Metal Screen Walls (includes disposal)", "floor.tearout.screen"],
    ["Demo Aluminum Patio Room Walls (includes disposal)", "floor.tearout.walls"],
    ["Demo Wood Walls (includes disposal)", "floor.tearout.walls"],
    ["Demo Wood Roof (includes disposal)", "floor.tearout.roof"],
    ["Demo Railing (includes disposal)", "floor.tearout.rails"],
    ['Bust out old 4" Slab (includes haul away)', "floor.tearout.slab"],
  ];
  for (const [name, box] of pairs) {
    const got = sub(name);
    hasAll(got, ["floor.tearout.yes", box], name);
  }
  // "Demo Metal Screen Walls" ends in WALLS and belongs to the SCREEN box
  // (user, 2026-09-19). It is the one pair where reading the last noun off
  // the option name gets the wrong box, which is why none of them are
  // inferred. Corrected from `walls` the same day it shipped.
  assert.ok(
    !sub("Demo Metal Screen Walls (includes disposal)").includes("floor.tearout.walls"),
    "the metal SCREEN walls option is the Screen box, not Walls",
  );
  // ...and the option that really is the Walls box still is.
  assert.ok(
    sub("Demo Aluminum Patio Room Walls (includes disposal)").includes(
      "floor.tearout.walls",
    ),
  );
  // The two wood rows only exist separately since the catalog split, and they
  // differ by one word. Neither may answer for the other.
  assert.ok(!sub("Demo Wood Deck (includes disposal)").includes("floor.tearout.walls"));
  assert.ok(!sub("Demo Wood Walls (includes disposal)").includes("floor.tearout.deck"));
  // Nothing torn out, no sub-boxes.
  hasNone(
    of({ selectedOptionNames: [] }),
    pairs.map(([, b]) => b),
    "no demo",
  );
}

// ── THE FLOOR ROWS THAT COME OFF A PRICED OPTION ───────────────────────────
{
  const li = (name, qty, dims) =>
    fillContract({ lineItems: [{ name, qty, dims }], selectedOptionNames: [name] });

  // Steps: quantity is the riser count, CLOSED because the package has a rail.
  const st = li("Composite Step and Rail", "4");
  hasAll(st.checks, ["floor.steps.yes", "floor.steps.closed"], "composite steps");
  assert.strictEqual(st.texts["floor.steps.risers"], "4");
  assert.strictEqual(st.texts["floor.steps.material"], "Composite");
  assert.strictEqual(li("Cedar Step and Rail", "3").texts["floor.steps.material"], "Cedar");
  // No step option: the row is the rep's, so it stays blank rather than NO.
  assert.ok(!("floor.steps.risers" in fillContract({}).texts));

  // Railing: wood and cedar name their own material. "Railing Vinyl or
  // Composite" is ONE row for two materials, so it cannot say which.
  const rw = li('Railing Wood 2x2 (up to 36" high, 4" OC)', "48");
  hasAll(rw.checks, ["floor.railing.yes"], "wood railing");
  assert.strictEqual(rw.texts["floor.railing.linft"], "48");
  assert.strictEqual(rw.texts["floor.railing.material"], "Wood");
  assert.strictEqual(
    li('Railing Cedar (up to 36" high, 4" OC)', "30").texts["floor.railing.material"],
    "Cedar",
  );
  const rv = li("Railing Vinyl or Composite", "22");
  assert.strictEqual(rv.texts["floor.railing.linft"], "22");
  assert.ok(!("floor.railing.material" in rv.texts), "one row, two materials: the rep's");

  // Skirting: the form wants LIN FT and every option is priced by SQ FT, so
  // the quantity is NOT written (user, 2026-09-19). The row is still crossed.
  for (const n of [
    "Vinyl Skirting Height 2ft or Less at Highest Point",
    "Vinyl Skirting Over 2ft in Height at Highest Point",
    "Vinyl or Wood Lattice Skirting",
  ]) {
    const sk = li(n, "80", ["120", "96"]);
    assert.ok(sk.checks.includes("floor.skirting.yes"), n);
    assert.ok(!("floor.skirting.linft" in sk.texts), "sq ft is not lin ft");
    assert.ok(!("floor.skirting.material" in sk.texts), "material is the rep's");
  }

  assert.ok(
    li("Insulate Under Decks or Ceilings R30 (includes PT plywood or soffit)", "100")
      .checks.includes("floor.insulate.yes"),
  );
  assert.ok(
    li('3/4" OSB Overlay (includes vapor barrier)', "100").checks.includes("floor.subfloor.yes"),
  );

  // Landing: three options, three materials, "5/4 deck boards" is WOOD.
  for (const [n, m] of [
    ["Landing 5/4 Deck Boards (4x4)", "Wood"],
    ["Landing Cedar (4x4)", "Cedar"],
    ["Landing Composite (4x4)", "Composite"],
  ]) {
    const l = li(n, "1");
    assert.ok(l.checks.includes("floor.landing.yes"), n);
    assert.strictEqual(l.texts["floor.landing.material"], m, n);
  }

  // Room deck: Basic package is FRAMED, Polydeck is POLYDECK, dims on both.
  const bd = li("Basic Deck Package for Rooms (includes up to 3 stairs)", "240", ["240", "144"]);
  hasAll(bd.checks, ["floor.roomdeck.yes", "floor.roomdeck.framed"], "basic deck");
  assert.ok(!bd.checks.includes("floor.roomdeck.polydeck"));
  assert.strictEqual(bd.texts["floor.roomdeck.w"], "20");
  assert.strictEqual(bd.texts["floor.roomdeck.l"], "12");
  const pd = li('Polydeck min 18" Above Grade (includes 3 steps and carriage beam)', "240", ["240", "144"]);
  hasAll(pd.checks, ["floor.roomdeck.yes", "floor.roomdeck.polydeck"], "polydeck");
  assert.ok(!pd.checks.includes("floor.roomdeck.framed"));

  for (const n of ["Basic Beef-Up Existing Deck", "Minimum Deck Beef Up"]) {
    assert.ok(li(n, "100").checks.includes("floor.resupport.yes"), n);
  }

  // Open deck: material off the name, dimensions off that option's own dims.
  for (const [n, m] of [
    ['Open Decking 5/4" Deck Boards (includes up to 3 stairs)', "Wood"],
    ["Cedar Open Decking", "Cedar"],
    ["Open Decking Composite (includes 3 steps)", "Composite"],
  ]) {
    const od = li(n, "160", ["192", "120"]);
    assert.ok(od.checks.includes("floor.opendeck.yes"), n);
    assert.strictEqual(od.texts["floor.opendeck.material"], m, n);
    assert.strictEqual(od.texts["floor.opendeck.w"], "16");
    assert.strictEqual(od.texts["floor.opendeck.l"], "10");
  }
}

// ── GLASS kneewalls and the transom's two lists ────────────────────────────
{
  // Row 94 is "Fixed glass knee walls location" -- only GLASS ones are listed
  // (user, 2026-09-19). A solid kneewall belongs to the skin rows above it.
  const k = fillContract({
    kneewalls: [
      { wall: "A", kind: "glass" },
      { wall: "B", kind: "solid" },
      { wall: "C", kind: "glass" },
    ],
  });
  hasAll(
    k.checks,
    ["walls.fixedglasskneewall.yes", "walls.fixedglasskneewall.loc.a",
     "walls.fixedglasskneewall.loc.c"],
    "glass kneewalls",
  );
  assert.ok(
    !k.checks.includes("walls.fixedglasskneewall.loc.b"),
    "a SOLID kneewall is not a fixed-glass one",
  );
  // All solid: the row is answered NO, not left blank.
  const allSolid = fillContract({ kneewalls: [{ wall: "A", kind: "solid" }] });
  assert.ok(allSolid.checks.includes("walls.fixedglasskneewall.no"));

  // Transom: one row, two lists, and a wall is in exactly one of them.
  const tr = fillContract({
    transoms: [
      { wall: "A", kind: "glass" },
      { wall: "B", kind: "solid" },
    ],
  });
  hasAll(
    tr.checks,
    ["walls.transom.yes", "walls.transom.glass.a", "walls.transom.panel.b"],
    "transoms",
  );
  hasNone(tr.checks, ["walls.transom.panel.a", "walls.transom.glass.b"], "never both");
}

// ── OSLI is always crossed on a door we supply (user, 2026-09-19) ──────────
{
  const d = of({ doors: [{ wall: "B", style: "storm" }, { wall: "A", style: "entry" }] });
  hasAll(d, ["doors.storm.osli", "doors.entry.osli"], "osli");
  // ...and never on a door that is not there.
  hasNone(of({ doors: [] }), ["doors.storm.osli", "doors.entry.osli"], "no doors");
  // Everything else about a door stays the rep's.
  hasNone(
    d,
    ["doors.storm.lefthinge", "doors.storm.righthinge", "doors.entry.inswing",
     "doors.entry.outswing", "doors.entry.lefthinge", "doors.entry.righthinge"],
    "hinge and swing are the rep's",
  );
}

// ── A RULE ALWAYS BEATS THE DEFAULT ────────────────────────────────────────
// The default pass exists to fill what nothing decided. If it ever ran first,
// or overwrote, every contract would read NO to everything while still looking
// completely filled in — which is the worst possible version of this feature.
{
  hasAll(
    of({
      roofStyle: "studio",
      wallColor: "tan",
      wallTypeName: '4" Single Pane',
      kneewallSolidStyle: "vinyl",
      doors: [{ wall: "B", style: "entry" }],
      gables: [{ wall: "A", kind: "solid" }],
      selectedOptionNames: ["Gutter and Downspout", "PTCAC 14,000 BTU"],
    }),
    [
      "roof.studio.yes",
      "walls.color.yes",
      "walls.singlepane.yes",
      "doors.entry.yes",
      "roof.wingpanel.yes",
      "roof.gutter.yes",
      "other.heatcool.yes",
    ],
    "rules win over the default",
  );

  // A PATIO COVER has a studio or gable roof of its own. Its shape arrives
  // separately because roofStyle is spent on "roof_only" — without it the cover
  // would default to NO on both roof rows, which is affirmatively wrong.
  hasAll(
    of({ roofStyle: "roof_only", roofOnlySubStyle: "gable", roofOptionName: 'Roof 4" Tan Gable' }),
    ["roof.gable.yes", "roof.studio.no", "roof.gable.tan", "roof.gable.4in"],
    "patio cover with a gable",
  );
  hasAll(
    of({ roofStyle: "roof_only", roofOnlySubStyle: "studio" }),
    ["roof.studio.yes", "roof.gable.no"],
    "patio cover with a studio",
  );
  // ...and a cover is not under the customer's existing roof; it carries one.
  hasAll(
    of({ roofStyle: "roof_only", roofOnlySubStyle: "studio" }),
    ["walls.underexisting.no"],
    "a cover has its own roof",
  );
}

// ── Nothing is GUESSED, and the fill SAYS what it skipped ───────────────────
{
  const r = fillContract({ roofStyle: "studio", roofOptionName: "Studio Roof" });
  assert.deepStrictEqual(
    r.checks.filter((c) => c.startsWith("roof.studio")),
    ["roof.studio.yes"],
    "an unknown colour and thickness leave those boxes blank",
  );
  assert.ok(r.skipped.includes("studio roof colour"));
  assert.ok(r.skipped.includes("studio roof thickness"));
  assert.ok(r.skipped.length >= 10, "every fill reports what it did not do");
}

// ── The word-boundary trap, which has already shipped once ──────────────────
// CLAUDE.md records a literal BACKSPACE where \b belonged disabling /\btan\b/i
// in useConfigureState.ts, so every tan patio cover got a WHITE ceiling.
assert.strictEqual(roofColourOf("Tantalum Roof"), null, "'Tantalum' is not tan");
assert.strictEqual(roofColourOf("Whitewashed Oak"), null, "'Whitewashed' is not white");
assert.strictEqual(roofColourOf('4" TAN studio'), "tan", "colour match is case-insensitive");
assert.strictEqual(roofThicknessOf('14" Studio'), null, "14 inch is not 4 inch");
assert.strictEqual(roofThicknessOf("4 inch Studio"), "4in");

// ── Every id a rule can emit MUST have a coordinate ─────────────────────────
// buildContractPdf THROWS on an unknown id rather than skipping it, so this is
// the check that stops that throw reaching a rep at a signing table.
{
  const map = SRC("contractMap.ts");
  const body = map.slice(map.indexOf("export const CHECKBOXES"));
  const coords = new Map(
    [
      ...body
        .slice(0, body.indexOf("} as const"))
        .matchAll(/"([\w.]+)":\s*\{\s*page:\s*(\d+),\s*x:\s*([\d.]+),\s*y:\s*([\d.]+)\s*\}/g),
    ].map((m) => [m[1], { page: +m[2], x: +m[3], y: +m[4] }]),
  );

  const emitted = new Set();
  const OPTIONS = [
    "Gutter and Downspout (gables have two)",
    "Architectural Shingle for House Roof - Close Match Color",
    "Rolled Roofing",
    "Sky Light Vented 22x46",
    "Sky Light Fixed 22x46",
    "Gable and Studio Flat Wall Tie-In",
    "Cap Existing Posts (underbuilds)",
    "Demo Wood Deck (includes disposal)",
    'Footers 12" Width with Existing Slab',
    "PTCAC 14,000 BTU Including Electric Hook-Up",
    "Base Electrical Package",
    "Additional Ceiling Fan (customer to supply fan)",
  ];
  for (const wallSystem of ["2_inch", "4_inch", "6_inch", null])
    for (const roofStyle of ["studio", "gable", "under_existing", "roof_only", null])
      for (const name of ['Roof 4" White Studio', 'Roof 6" Tan Gable', ""])
        for (const wallColor of ["white", "tan", "bronze", null])
          for (const wallTypeName of ['4" White Single Pane', '4" White G1 Insulated', ""])
            for (const kneewallSolidStyle of ["vinyl", "panel", null])
              for (const gk of ["glass", "solid"])
                for (const style of ["storm", "entry", "screen", "french", "sliding"])
                  for (const wall of ["A", "B", "C"])
                    fillContract({
                      wallSystem,
                      roofStyle,
                      roofOptionName: name,
                      wallColor,
                      wallTypeName,
                      kneewallSolidStyle,
                      gables: [{ wall, kind: gk }],
                      doors: [{ wall, style }],
                      selectedOptionNames: OPTIONS,
                    }).checks.forEach((c) => emitted.add(c));

  for (const id of emitted) {
    assert.ok(coords.has(id), `contractFill can emit "${id}" but contractMap has no coordinate`);
  }
  assert.ok(emitted.size >= 35, `expected the whole first pass, got ${emitted.size}`);

  // Coordinates are PDF POINTS with a BOTTOM-LEFT origin — the conversion that
  // silently puts every mark upside down.
  for (const [id, c] of coords) {
    assert.strictEqual(c.page, 0, `${id}: the form is page 0`);
    assert.ok(c.x > 0 && c.x < 612, `${id}: x ${c.x} is off the page`);
    assert.ok(c.y > 0 && c.y < 1008, `${id}: y ${c.y} is off the page`);
  }
  // The studio row sits ABOVE the gable row on the form, so with a bottom-left
  // origin its y must be LARGER. If those ever swap, every roof on every
  // contract is recorded as the other kind — and it still looks filled in.
  assert.ok(
    coords.get("roof.studio.yes").y > coords.get("roof.gable.yes").y,
    "studio must sit above gable — check the bottom-left origin",
  );
  // A NO box sits on the SAME row as its YES and to the RIGHT of it. Swap a
  // pair and every answer on the contract is recorded as its opposite while
  // still looking filled in — the same failure the studio/gable check above
  // exists for, and the reason these coordinates were read off the detector
  // rather than measured by eye.
  for (const [id, c] of coords) {
    if (!id.endsWith(".no")) continue;
    const yes = coords.get(id.slice(0, -3) + ".yes");
    assert.ok(yes, `${id} has no matching .yes`);
    assert.ok(
      Math.abs(c.y - yes.y) <= 1.5,
      `${id} is not on the same row as its yes (${c.y} vs ${yes.y})`,
    );
    assert.ok(
      c.x - yes.x > 8 && c.x - yes.x < 30,
      `${id} must sit just right of its yes, not ${(c.x - yes.x).toFixed(1)}pt away`,
    );
  }
  // ...and every row a rule can answer NO to has that coordinate. An unmapped
  // one makes buildContractPdf THROW at the signing table.
  for (const id of emitted) {
    if (!id.endsWith(".yes")) continue;
    const no = id.slice(0, -4) + ".no";
    if (emitted.has(no)) assert.ok(coords.has(no), `${no} is emitted but unmapped`);
  }

  // Within a row the order on the form is YES, NO, White, Tan, 4", 6".
  const row = ["yes", "no", "white", "tan", "4in", "6in"].map(
    (k) => coords.get("roof.studio." + k).x,
  );
  for (let i = 1; i < row.length; i++)
    assert.ok(row[i] > row[i - 1], `studio row out of order at ${i}: ${row}`);
  // Same for the product-line block, which runs DOWN the page.
  const prod = ["allseason6", "threeseason4", "screen2", "roofonly"].map(
    (k) => coords.get("product." + k).y,
  );
  for (let i = 1; i < prod.length; i++)
    assert.ok(prod[i] < prod[i - 1], `product rows out of order at ${i}: ${prod}`);
  // And the three door-location columns run left to right.
  for (const row of ["storm", "entry"]) {
    const loc = ["a", "b", "c"].map((k) => coords.get(`doors.${row}.loc.${k}`).x);
    assert.ok(loc[0] < loc[1] && loc[1] < loc[2], `${row} locations out of order: ${loc}`);
  }

  console.log(
    `contract: ${coords.size} boxes mapped, ${emitted.size} reachable, ` +
      "every one has a coordinate and the rows are in form order",
  );
}
