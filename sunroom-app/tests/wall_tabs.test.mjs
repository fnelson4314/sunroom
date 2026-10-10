// The wall A/B/C picker marks walls that have not been filled out.
//   node tests/wall_tabs.test.mjs
//
// A wall with no width or no height BLOCKS generation (dimBlockers in
// useConfigureState uses the same test), and a 3-wall room let A and C sit
// blank because their tabs were never opened. The tabs looked identical whether
// a wall was finished or untouched, so the only hint was a blocker message on a
// different screen. Also pins that WallBuilder and ScreenRoomBuilder both go
// through this ONE component — they each carried a byte-identical copy of the
// row, which is how two copies of one rule drift.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import { act, create } from "react-test-renderer";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(APP_ROOT);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
const code = ts.transpileModule(read("./components/configure/WallTabs.tsx"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
}).outputText;

const ALERT = "ALERT";
const module = { exports: {} };
new Function("require", "module", "exports", code)((name) => {
  if (name === "react-native")
    return {
      Text: "Text",
      TouchableOpacity: "Touchable",
      View: "View",
      StyleSheet: { create: (s) => s },
    };
  if (name.includes("constants/Colors"))
    return {
      Colors: {
        status: { failed: ALERT },
        surface: "surface",
        surfaceAlt: "surfaceAlt",
        border: "border",
        primary: "primary",
        text: { secondary: "sec" },
      },
    };
  if (name.includes("constants/Typography")) return { FontSize: { callout: 16 } };
  return require(name);
}, module, module.exports);
const WallTabs = module.exports.default;

const wall = (id, widthIn = "144", heightIn = "96") => ({ id, widthIn, heightIn });
const render = (walls, activeWallId = "A", onChange = () => {}) => {
  let tree;
  act(() => {
    tree = create(React.createElement(WallTabs, { walls, activeWallId, onChange }));
  });
  return tree;
};
// A tab's flattened style, in the order the component composes it.
const flat = (node) =>
  Object.assign({}, ...[node.props.style].flat(9).filter(Boolean));
const tabs = (tree) => tree.root.findAllByType("Touchable");

// An unfilled wall is marked: the alert border AND a dot, on top of the label.
// One cue on a small tab is easy to miss on an iPad at arm's length.
// (Sitting on wall A so the other two are judged on their dimensions alone —
// the selected tab has its own fill and is covered by the next case.)
{
  const walls = [wall("A"), wall("B", ""), wall("C", "144", "")];
  const tree = render(walls, "A");
  const [a, b, c] = tabs(tree);
  assert.equal(flat(a).borderColor, "primary", "the selected wall reads selected");
  assert.equal(flat(b).borderColor, ALERT, "no width must be marked");
  assert.equal(flat(c).borderColor, ALERT, "no height must be marked");
  assert.equal(
    tree.root.findAllByType("View").filter((v) => flat(v).width === 7).length,
    2,
    "one dot per unfilled wall, and none on the finished one",
  );
  // ...and a finished wall the rep is NOT on goes fully quiet.
  const other = render(walls, "B");
  assert.equal(flat(tabs(other)[0]).borderColor, "border");
}

// The SELECTED tab keeps the primary fill even when it is unfilled — the rep is
// standing on it, and "which wall am I editing" has to survive the warning.
// The dot flips to white so the warning survives too.
{
  const tree = render([wall("A", ""), wall("B")], "A");
  const [a] = tabs(tree);
  assert.equal(flat(a).backgroundColor, "primary", "selected still reads selected");
  const dot = tree.root.findAllByType("View").find((v) => flat(v).width === 7);
  assert.equal(flat(dot).backgroundColor, "#fff", "the dot carries the warning");
}

// A one-wall design has no picker at all.
assert.equal(render([wall("B")]).root.findAllByType("Touchable").length, 0);

// Tapping reports the wall id, unchanged from the two rows this replaced.
{
  const picked = [];
  const tree = render([wall("A"), wall("B")], "A", (id) => picked.push(id));
  act(() => tabs(tree)[1].props.onPress());
  assert.deepEqual(picked, ["B"]);
}

// STRUCTURAL: both builders must go through this component. A local copy of the
// row is what the extraction removed, and it would silently stop marking walls
// in whichever builder kept it.
for (const f of ["./components/configure/WallBuilder.tsx", "./components/configure/ScreenRoomBuilder.tsx"]) {
  const src = read(f);
  assert.ok(src.includes("<WallTabs"), `${f} must render WallTabs`);
  assert.ok(
    !/styles\.tabActive/.test(src),
    `${f} must not keep its own copy of the wall tab row`,
  );
}
console.log(
  "wall tabs: unfilled walls are marked, selection still reads, both builders share one row",
);
