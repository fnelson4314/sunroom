// A HINGED DOOR HAS TO LOOK LIKE A DOOR (user, 2026-09-21: "an entry and
// storm door just look like a fixed pane rn tbh").
//   node tests/door_hardware.test.mjs
//
// An entry or storm door draws no split -- it is one leaf -- so with the same
// glass tint every glazed unit uses it was pixel for pixel a fixed pane.
// Picking "Entry Door" in the unit editor changed nothing on the wall.
//
// This RENDERS the real WallCanvas and looks for the hardware in the tree,
// rather than grepping the source for a JSX fragment: the question is "does
// an entry door draw a handle", and only a render answers that. The hook and
// the canvas maths are the REAL modules; only the leaves of the tree (Icon,
// SolidFill, react-native) are stubbed.
import assert from "node:assert";
import { readFileSync } from "node:fs";
import React from "react";
import { act, create } from "react-test-renderer";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const cjs = (p) =>
  ts.transpileModule(read(p), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText;

const load = (p, deps) => {
  const mod = { exports: {} };
  new Function("require", "module", "exports", cjs(p))(
    (name) => {
      for (const [k, v] of Object.entries(deps)) if (name.endsWith(k)) return v;
      // Any OTHER leaf component renders as an empty node. What must be real
      // is the hook, the canvas maths and the palette -- those are named
      // above, and anything outside components/ still throws, so a new
      // dependency cannot be stubbed away without someone noticing.
      if (/^(@\/components\/|\.\/)/.test(name))
        return new Proxy(
          {},
          { get: () => () => React.createElement("Stub") },
        );
      if (name.endsWith("utils/selectAll")) return { selectAll: {}, selectAllOnFocus: () => {} };
      throw new Error("unstubbed import: " + name);
    },
    mod,
    mod.exports,
  );
  return mod.exports;
};

const RN = {
  Modal: "Modal",
  Platform: { OS: "ios" },
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  StyleSheet: { create: (s) => s, absoluteFillObject: {} },
  Text: "Text",
  TextInput: "TextInput",
  TouchableOpacity: "Touchable",
  View: "View",
};
const hook = load("./hooks/useConfigureState.ts", { react: { useState: () => [] } });
const math = load("./components/configure/wallCanvasMath.ts", {});
const stub = (names) =>
  Object.fromEntries(names.map((n) => [n, () => React.createElement("View")]));

const wb = load("./components/configure/WallBuilder.tsx", {
  // TS's interop emits `react_1.default.Fragment`, and the ESM namespace
  // has no `default` of its own.
  react: { ...React, default: React },
  "react/jsx-runtime": await import("react/jsx-runtime"),
  "react-native": RN,
  // The knob set is one SVG; its shapes render as named nodes with props.
  "react-native-svg": { default: "Svg", Circle: "Circle", Ellipse: "Ellipse" },
  "hooks/useConfigureState": hook,
  "hooks/useIsPhone": { usePhoneCanvasBox: () => ({}) },
  "configure/wallCanvasMath": math,
  "constants/Colors": { Colors: require_colors() },
  "constants/Brand": { IS_DEMO: false },
  "constants/Theme": {
    Hairline: { thin: 0.5, base: 1, thick: 1.5 },
    Radius: { sm: 8, md: 12, lg: 18, pill: 999 },
    Space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 },
  },
  "constants/Typography": {
    FontSize: new Proxy({}, { get: () => 14 }),
    Numeric: {},
  },
  "ui/Icon": { default: () => React.createElement("Icon") },
  "ui/FtInInput": { default: () => React.createElement("FtIn") },
  "ui/LimitNote": { default: () => null, limitField: {} },
  "ui/OptionChip": { default: () => null },
  // The real look, so the leaf/handle assertions run with it applied.
  "./canvasLook": load("./components/configure/canvasLook.ts", {}),
  "./solids": { ...stub(["SolidFill", "SolidStylePicker"]), SidingColor: React.createContext(null) },
  "configure/WallTabs": { default: () => null },
});

function require_colors() {
  // The real palette, so a colour assertion is against the shipping value.
  const src = read("./constants/Colors.ts");
  const brand = read("./constants/Brand.ts");
  const pick = (s, k) => new RegExp(k + ':\\s*"(#[0-9A-Fa-f]{3,8})"').exec(s)?.[1];
  return {
    primary: pick(brand, "primary") ?? "#0A4A9F",
    primaryTint: "#E7EFFA",
    background: pick(src, "background"),
    surface: pick(src, "surface"),
    surfaceAlt: pick(src, "surfaceAlt"),
    border: pick(src, "border"),
    white: "#FFFFFF",
    text: { primary: "#16202E", secondary: "#465364", tertiary: "#6B7280", onPrimary: "#fff" },
    status: { failed: "#E1251B" },
  };
}

const { WallCanvas, getFrameColor, DIVIDER_WIDTH } = wb;
assert.ok(WallCanvas, "WallCanvas must be exported");

/** The wall the rep sees: three units, one of which is the door under test. */
const wallWith = (panelType, doorStyle, handleSide) => ({
  id: "B",
  widthIn: "240",
  heightIn: "96",
  units: 3,
  panelTypes: ["fixed_glass", panelType, "fixed_glass"],
  unitMaterials: Array.from({ length: 3 }, () => ({ transom: "glass", kneewall: "glass" })),
  unitTransomHeights: ["", "", ""],
  unitKneewallHeights: ["", "", ""],
  unitDoorStyles: ["sliding", doorStyle, "sliding"],
  unitSlideDirs: ["left", "left", "left"],
  ...(handleSide ? { unitHandleSides: ["right", handleSide, "right"] } : {}),
  splitTransom: false,
  splitKneewall: false,
  solidPanelMaterial: "panel",
  unitWidths: ["80", "80", "80"],
  unitLocked: [false, false, false],
  gableGlass: null,
});

const draw = (panelType, doorStyle, frameColor = getFrameColor("white"), handleSide) => {
  let tree;
  act(() => {
    tree = create(
      React.createElement(WallCanvas, {
        wall: wallWith(panelType, doorStyle, handleSide),
        frameWidth: DIVIDER_WIDTH["4_inch"],
        frameColor,
        roofStyle: "studio",
        mountHeight: "132",
        defaultTransomHeightIn: "18",
        defaultKneewallHeightIn: "24",
        transomSolidStyle: "panel",
        kneewallSolidStyle: "panel",
        wingSolidStyle: "panel",
        onUnitPress: () => {},
      }),
    );
  });
  return tree.root;
};

/**
 * One MERGED style per node, the way react-native flattens a style array.
 * Collecting the array's members separately looks equivalent and is not: the
 * leaf's `borderWidth` is in the StyleSheet and its `borderColor` is in the
 * inline object beside it, so no single member carries both.
 */
const styles = (root) =>
  root.findAll(() => true, { deep: true }).map((n) => {
    const s = n.props?.style;
    const parts = Array.isArray(s) ? s.flat(3).filter(Boolean) : s ? [s] : [];
    return Object.assign({}, ...parts);
  });

// Hardware wears the colour that reads on the frame (hardwareColorFor):
// matte black on white/tan, satin nickel on bronze.
const HANDLE = hook.hardwareColorFor(getFrameColor("white"));
assert.strictEqual(HANDLE, "#26292d", "dark hardware on a white frame");
assert.strictEqual(hook.hardwareColorFor(getFrameColor("tan")), "#26292d", "dark hardware on a tan frame");
assert.strictEqual(hook.hardwareColorFor(getFrameColor("bronze")), "#c9cdd2", "light hardware on a bronze frame");
// Hardware is a styled box (the storm lever) or an SVG shape (the entry
// knob set), read back as {width, height, svg}.
const hardware = (root) => [
  ...styles(root).filter((s) => s && s.backgroundColor === HANDLE),
  ...root
    .findAll((n) => (n.type === "Circle" || n.type === "Ellipse") && n.props.fill === HANDLE)
    .map((n) => ({
      svg: n.type,
      cy: n.props.cy,
      cx: n.props.cx,
      width: 2 * (n.props.r ?? n.props.rx),
      height: 2 * (n.props.r ?? n.props.ry),
    })),
];
const handles = (root) => hardware(root).length;
// The leaf: the one node bordered in the wall's frame colour.
const leafOf = (root, frameColor) =>
  styles(root).filter((s) => s && s.borderWidth > 0 && s.borderColor === frameColor && s.position === "absolute");
const leaves = (root, frameColor) => leafOf(root, frameColor).length;

// ── The report: a hinged door is not a pane ──────────────────────────────
// And not a slider either (user, 2026-10-20): a vertical pull is what a
// sliding door wears. Storm = a short SIDEWAYS lever; entry = a round knob
// with a smaller deadbolt above it, in a leaf twice as heavy.
{
  const root = draw("door", "storm");
  const h = hardware(root);
  assert.strictEqual(h.length, 1, "a storm door has one lever");
  assert.ok(h[0].width > h[0].height, "the storm lever is sideways");
  assert.strictEqual(leaves(root, getFrameColor("white")), 1, "storm leaf outline");
}
{
  const root = draw("door", "entry");
  const h = hardware(root);
  assert.strictEqual(h.length, 2, "an entry door has a knob and a deadbolt");
  // Deadbolt above, a circle; the knob below it an OVAL, taller than wide
  // (user, 2026-10-26). ONE SVG, so the browser cannot snap the two apart:
  // as separate boxes they came out different sizes on a zoomed-out drawing
  // and drifted off a shared centre. Same cx = one centre line, exactly.
  const bolt = h.find((k) => k.svg === "Circle"), knob = h.find((k) => k.svg === "Ellipse");
  assert.ok(bolt && knob, "the deadbolt and knob are SVG shapes, not boxes");
  assert.strictEqual(bolt.cx, knob.cx, "the knob is centred exactly under the deadbolt");
  assert.ok(bolt.cy < knob.cy, "the deadbolt is above");
  assert.ok(knob.height > knob.width, "the knob is an oval, taller than wide");
  assert.ok(bolt.width < knob.width, "the deadbolt is the smaller piece");
  assert.strictEqual(leaves(root, getFrameColor("white")), 1, "entry leaf outline");
}
// The frame round the glass is AT SCALE (user, 2026-10-20): 6in entry, 4in
// storm. The fixture's wall is 96in tall, so px/in is canvas height / 96.
{
  const fc = getFrameColor("white");
  const e = leafOf(draw("door", "entry"), fc)[0].borderWidth;
  const s = leafOf(draw("door", "storm"), fc)[0].borderWidth;
  assert.ok(e > s, `entry (${e}px) must be heavier than storm (${s}px)`);
  assert.ok(Math.abs(e / s - 1.5) < 0.3, `6in : 4in, got ${e}:${s}`);
}

// ── ON THE FRAME, on the side the rep picked (user, 2026-10-20) ──────────
// The hardware box sits centred in the latch-side stile: offset OUTSIDE the
// leaf's inner edge by half (border + its own width), on that side only.
for (const style of ["entry", "storm"])
  for (const side of ["left", "right"]) {
    const s = styles(draw("door", style, getFrameColor("white"), side));
    const box = s.find((x) => x.position === "absolute" && x.top === "48%");
    assert.ok(box, `${style}: hardware box drawn`);
    const other = side === "left" ? "right" : "left";
    assert.ok(box[side] < 0 && box[other] === undefined, `${style} hardware on the ${side} stile`);
  }

// ── A FRENCH door is TWO ENTRY DOORS (user, 2026-10-26) ──────────────────
// Two leaves in the entry door's 6in frame, each with a knob and deadbolt on
// the stile where they meet (no side to pick: hinges are at the jambs).
{
  const fc = getFrameColor("white");
  const root = draw("door", "french");
  const h = hardware(root);
  assert.strictEqual(h.length, 4, "a knob and a deadbolt on each leaf");
  assert.ok(h.every((k) => k.svg), "drawn as SVG, so both leaves match exactly");
  assert.strictEqual(h.filter((k) => k.height > k.width).length, 2, "an oval knob on each leaf");
  const halves = styles(root).filter((x) => x && x.borderWidth > 0 && x.borderColor === fc && x.flex === 1);
  assert.strictEqual(halves.length, 2, "two leaves");
  const entryBorder = leafOf(draw("door", "entry"), fc)[0].borderWidth;
  for (const l of halves) assert.strictEqual(l.borderWidth, entryBorder, "each leaf framed like an entry door");
  const boxes = styles(root).filter((x) => x.position === "absolute" && x.top === "48%");
  assert.ok(boxes.some((x) => x.right < 0) && boxes.some((x) => x.left < 0), "hardware on the two meeting stiles");
}

// ── SLIDING IS DELIBERATELY LEFT ALONE ───────────────────────────────────
// It splits AND carries the slide arrow, so it never read as a pane -- and a
// pull at the meeting stile would sit under that arrow.
assert.strictEqual(handles(draw("door", "sliding")), 0, "a sliding door keeps its arrow");

// ── AND NOTHING ELSE GROWS HARDWARE ──────────────────────────────────────
// Including a unit carrying a LEFTOVER door style: unitDoorStyles is per
// unit and is not cleared when the panel type changes, so a bay switched
// from an entry door back to fixed glass still reads "entry" there. Sweeping
// only "sliding" leaves that case invisible -- found by mutation, because
// dropping the `isDoor` test passed a sweep where every fixture said
// "sliding" and the mutated condition was false anyway.
for (const pt of ["fixed_glass", "fixed_tk", "oper_tk", "solid_panel"])
  for (const leftover of ["sliding", "entry", "french"])
    assert.strictEqual(
      handles(draw(pt, leftover)),
      0,
      `${pt} must not draw a handle, even with a leftover "${leftover}" style`,
    );

// ── A DOOR WITH A TRANSOM IS STILL A DOOR ────────────────────────────────
// door_t puts a transom band above the leaf, so the hardware has to follow
// the glass band down rather than sit at the top of the unit.
assert.strictEqual(handles(draw("door_t", "storm")), 1, "door_t needs its handle too");

// ── THE LEAF TAKES THE WALL'S OWN FRAME COLOUR ───────────────────────────
// The screen builder's comment records this exact bug: its door frame was a
// hardcoded grey, so a tan or bronze room had one grey door in it.
for (const colour of ["tan", "bronze"]) {
  const fc = getFrameColor(colour);
  assert.strictEqual(
    leaves(draw("door", "storm", fc), fc),
    1,
    `a ${colour} room's door leaf must be ${colour}, not a hardcoded grey`,
  );
}

console.log(
  "door hardware: hinged doors draw a leaf and a handle, sliding keeps its arrow, nothing else changes",
);
