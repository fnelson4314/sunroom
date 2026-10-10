// WHICH WAY AN OPERABLE PANEL SLIDES — the app half.
//   node tests/slide_dir.test.mjs
//
// The rep picks a direction per unit (user, 2026-09-19). The renderer's half is
// tests/test_slide_dir.js in sunroom-3d, which stands a camera outside each wall
// and measures which side the sash lands on. This half covers the three things
// that live in the app:
//
//  1. TRAVEL vs SIDE. They are opposite on a two-panel slider, the app stores
//     travel (what the rep says out loud) and the renderer is sent the side, and
//     `operableSideFor` is the only place that inversion exists. Getting it
//     backwards mirrors every slider in the job while looking perfectly normal.
//  2. THE DEFAULT IS THE OLD DRAWING. Every draft saved before this has no
//     array at all; it must still render the sash exactly where it always was.
//  3. WHICH UNITS EVEN SLIDE. A fixed pane and a hinged entry door have no
//     direction, and offering one would be a control that does nothing.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const SRC = readFileSync(new URL("./hooks/useConfigureState.ts", APP_ROOT), "utf8");

// Lifted from the hook and transpiled, not mirrored — a hand copy grades itself.
const lift = (name) => {
  const at = SRC.indexOf("export const " + name);
  assert.ok(at > 0, `useConfigureState must export ${name}`);
  // To the end of the STATEMENT, not to the next blank line: the hook is
  // CRLF, so a two-newline probe matches nothing and swallows the rest of
  // the file. None of the three declarations holds a semicolon of its own.
  const end = SRC.indexOf(";", at);
  assert.ok(end > at, "could not find the end of " + name);
  return SRC.slice(at, end + 1).replace(/^export /gm, "");
};
const js = ts.transpileModule(
  [lift("DEFAULT_SLIDE_DIR"), lift("operableSideFor"), lift("unitSlides")].join("\n"),
  { compilerOptions: { target: ts.ScriptTarget.ES2020 } },
).outputText;
const { DEFAULT_SLIDE_DIR, operableSideFor, unitSlides } = new Function(
  js + "\nreturn { DEFAULT_SLIDE_DIR, operableSideFor, unitSlides };",
)();

// ── 1. Travel and side are OPPOSITE ─────────────────────────────────────────
// A sash sitting on the left has nowhere to go but right. If these ever agree,
// every slider in the job is drawn on the wrong half.
assert.equal(operableSideFor("left"), "right", "travelling left means sitting right");
assert.equal(operableSideFor("right"), "left", "travelling right means sitting left");
for (const d of ["left", "right"]) {
  assert.notEqual(operableSideFor(d), d, `travel and side must not agree (${d})`);
}

// ── 2. The default reproduces the pre-2026-09-19 drawing ────────────────────
// Every render before this drew the sash on the viewer's LEFT, with no way to
// choose. Left is where it sits, so RIGHT is the way it travels.
assert.equal(DEFAULT_SLIDE_DIR, "right", "the default must be the old geometry");
assert.equal(
  operableSideFor(DEFAULT_SLIDE_DIR),
  "left",
  "the default sash sits on the viewer's left, as it always did",
);

// ── 3. Only units that actually slide get the control ───────────────────────
for (const pt of ["oper", "oper_kneewall", "oper_tk"]) {
  assert.ok(unitSlides(pt, "sliding"), `${pt} is operable and slides`);
  // An operable window has no door style, so it slides whatever is stored
  // beside it — a stale "entry" left over from a panel-type change must not
  // silently take its control away.
  assert.ok(unitSlides(pt, "entry"), `${pt} slides regardless of door style`);
}
for (const pt of ["door", "door_t"]) {
  assert.ok(unitSlides(pt, "sliding"), `a sliding ${pt} slides`);
  for (const style of ["entry", "storm", "french"]) {
    assert.ok(!unitSlides(pt, style), `a ${style} ${pt} is hinged, not sliding`);
  }
}
for (const pt of ["fixed_glass", "fixed_transom", "fixed_kneewall", "fixed_tk", "solid_panel"]) {
  assert.ok(!unitSlides(pt, "sliding"), `${pt} does not slide`);
}

// ── The payload sends the SIDE, resolved once ───────────────────────────────
// scene.html is a separate file in a separate language. If it owned a second
// copy of the travel -> side inversion the two could drift, and the drawing
// would disagree with the control that set it.
{
  assert.match(
    SRC,
    /unitSlideSides: Array\.from\([\s\S]{0,200}?operableSideFor\(/,
    "the renderer payload must carry the SIDE, resolved by operableSideFor",
  );
  // ...and a wall with no array at all still sends a full one, or the renderer
  // silently falls back per unit and an old draft could render half-and-half.
  assert.match(
    SRC,
    /unitSlideSides: Array\.from\(\{ length: wall\.units \}/,
    "every unit must be sent a side, not just the ones with a stored direction",
  );
}

// ── The toggle survives a unit-count change ─────────────────────────────────
// Same rule unitDoorStyles already follows: re-measuring a wall re-shares the
// widths and must not silently reset what the rep chose on the units that stay.
assert.match(
  SRC,
  /const newSlideDirs = Array\.from\([\s\S]{0,160}?w\.unitSlideDirs\?\.\[i\] \?\? DEFAULT_SLIDE_DIR/,
  "a unit-count change must carry the chosen directions across",
);

console.log(
  "slide direction: travel and side stay opposite, the default is the old drawing, and only sliding units get the control",
);
