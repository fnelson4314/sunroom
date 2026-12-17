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
const source = readFileSync(new URL("./components/DesignPresentation.tsx", APP_ROOT), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS,
} }).outputText;
const module = { exports: {} };
new Function("require", "module", "exports", compiled)((name) => {
  if (name === "react-native") return {
    ActivityIndicator: "Loading", Image: "Image", Modal: "Modal", Text: "Text", View: "View",
    StyleSheet: { create: (s) => s, absoluteFillObject: {} },
    PanResponder: { create: (handlers) => ({ panHandlers: handlers }) },
  };
  if (name === "react-native-safe-area-context") return { SafeAreaView: "SafeAreaView" };
  if (name.includes("ui/Button")) return { default: "Button" };
  if (name.includes("PhotoViewer")) return { default: () => null };
  if (name.includes("constants/")) return { Space: {}, FontSize: {} };
  return require(name);
}, module, module.exports);
const Presentation = module.exports.default;
let closed = 0;
const urls = Object.freeze(["first", "second"]);
let tree;
await act(() => { tree = create(React.createElement(Presentation, {
  renderUrls: urls, initialIndex: 1, beforeUri: "original", onClose: () => closed++,
})); });
const button = (label) => tree.root.findAllByType("Button").find((b) => b.props.label === label);
const image = () => tree.root.findAllByType("Image").find((i) => i.props.accessibilityLabel.startsWith("Proposed"));
assert.equal(image().props.source.uri, "second");
assert.equal(button("Next").props.disabled, true);
assert.ok(tree.root.findAllByType("Image").some((i) => i.props.source.uri === "original"));
const stage = () => tree.root.findAllByType("View").find((v) => v.props.onLayout);
const slider = () => tree.root.findAllByType("View").find((v) => v.props.onPanResponderMove);
await act(() => stage().props.onLayout({nativeEvent:{layout:{width:800}}}));
assert.equal(image().parent.props.style[1].width,0,"presentation opens with the full Before image and slider at the left edge");
await act(() => slider().props.onPanResponderMove({nativeEvent:{locationX:200}}));
assert.equal(image().parent.props.style[1].width,200);
assert.equal(image().props.style.width,800,"render must not shrink inside the revealed portion");
await act(() => stage().props.onLayout({nativeEvent:{layout:{width:400}}}));
assert.equal(image().parent.props.style[1].width,100,"resize preserves slider proportion");
await act(() => slider().props.onPanResponderMove({nativeEvent:{locationX:900}}));
assert.equal(image().parent.props.style[1].width,400);
await act(() => slider().props.onPanResponderMove({nativeEvent:{locationX:-30}}));
assert.equal(image().parent.props.style[1].width,0);
await act(() => button("Previous").props.onPress());
assert.equal(image().props.source.uri, "first");
assert.equal(button("Previous").props.disabled, true);
await act(() => image().props.onError());
assert.equal(tree.root.findAllByType("Image").length, 0);
await act(() => button("Retry image").props.onPress());
assert.equal(image().props.source.uri, "first");
await act(() => button("Done").props.onPress());
assert.equal(closed, 1);
assert.deepEqual(urls, ["first", "second"]);
await act(() => tree.unmount());
console.log("Presentation: selected image, before/after drag, resize, clamping, navigation boundaries, retry and exit pass; source images unchanged.");
