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
const source = readFileSync(new URL("./app/editor.tsx", APP_ROOT), "utf8");
const code = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS,
} }).outputText;
const routes = [], scrolls = [], steps = [], saved = [];
let releaseSave = null;
let draftId;
// Mutable so a second mount can arrive with a different live render, which is
// what reopening a design after a touch-up actually looks like.
let params = { sessionId: "saved", draftId: "", renderUrls: '["one","two"]' };
const context = {
  photoUri: "original", lastRender: { key: "key", sessionId: "saved", renderUrls: ["one", "two"] },
  reachStep: (s) => steps.push(s), setDraftId: (id) => { draftId = id; }, setLastRender() {},
};
const tokens = new Proxy(() => 16, { get: () => tokens });
const module = { exports: {} };
new Function("require", "module", "exports", code)((name) => {
  if (name === "react-native") return {
    Image: "Image", Pressable: "Pressable", ScrollView: "ScrollView", Text: "Text", TextInput: "TextInput", View: "View",
    StyleSheet: { create: (s) => s }, PanResponder: { create: () => ({ panHandlers: {} }) }, Share: { share: async () => {} },
    useWindowDimensions: () => ({ width: 834, height: 1194 }),
  };
  if (name === "expo-router") return {
    useLocalSearchParams: () => params,
    useNavigation: () => ({ setOptions() {} }), router: { replace: (r) => routes.push(r), back() {} },
  };
  if (name.includes("contexts/DesignSession")) return { useDesignSession: () => context };
  if (name.includes("services/api")) return {
    // A design with no config in memory refetches its row (Examples filter).
    getSession: async () => null,
    // Records which render the editor tells the server is the picked one.
    // `releaseSave` lets a write be held open, so the serialization can be
    // exercised: while one is in flight, later picks must collapse to the last.
    updateSession: async (_id, body) => {
      saved.push(body.render_url);
      if (releaseSave) await new Promise((r) => { releaseSave = r; });
    },
  };
  if (name.includes("services/watchMode")) return { useWatch: () => null };
  if (name.includes("utils/confirm") || name.includes("utils/goHome")) return {};
  if (name.includes("constants/")) return new Proxy({}, { get: () => tokens });
  if (name.includes("ui/Button")) return { default: "Button", IconButton: "IconButton" };
  if (name.includes("ui/Layout")) return { Column: "Column" };
  if (name.startsWith("@/components/")) return { default: name.split("/").at(-1) };
  return require(name);
}, module, module.exports);
let tree;
await act(() => { tree = create(React.createElement(module.exports.default), {
  createNodeMock: (element) => element.type === "ScrollView" ? { scrollTo: (value) => scrolls.push(value) } : {},
}); });
const button = (label) => tree.root.findAllByType("Button").find((b) => b.props.label === label);
assert.equal(draftId, "saved");
assert.ok(steps.includes(3));
assert.equal(tree.root.findAllByType("TextInput").length, 0);
await act(() => button("Image touch-ups").props.onPress());
await act(() => tree.root.findByType("TextInput").props.onChangeText("Brighten sky"));
await act(() => button("Hide image touch-ups").props.onPress());
await act(() => button("Image touch-ups").props.onPress());
assert.equal(tree.root.findByType("TextInput").props.value, "Brighten sky");
const imageLayout = tree.root.findAllByType("View").find((v) => v.props.onLayout);
await act(() => imageLayout.props.onLayout({ nativeEvent: { layout: { width: 800 } } }));
// ── The picked render must be PERSISTED, not just passed to the quote ───────
// The gallery hint promises the render you are viewing is the one used for the
// quote and the share. It was a navigation parameter only, so the home card,
// session detail, the PDF and the customer's page kept showing whichever render
// the pipeline wrote last (real report on session 2e71aae7: a touch-up was live
// and home still showed the original it replaced).
assert.deepEqual(saved, [], "mounting must not rewrite the row's live render");
const pick = (n) => tree.root.findAllByType("Pressable").find((p) => p.props.accessibilityLabel === `Select design image ${n}`).props.onPress();
await act(() => pick(2));
assert.deepEqual(saved, ["two"], "picking a render saves it");
// Re-picking the same one is not a write.
await act(() => pick(2));
assert.deepEqual(saved, ["two"]);

// Serialized: with a write held open, intermediate picks are skipped and the
// LAST one still wins, so a slow response can never land an older pick after a
// newer one -- which would be the reported bug all over again.
releaseSave = () => {};
await act(() => pick(1));
assert.deepEqual(saved, ["two", "one"]);
await act(() => pick(2));
await act(() => pick(1));
assert.deepEqual(saved, ["two", "one"], "queued picks wait for the write in flight");
const finish = releaseSave; releaseSave = null;
await act(async () => { finish(); });
assert.deepEqual(saved, ["two", "one"], "the newest pick was already the saved one");
await act(() => pick(2));
assert.deepEqual(saved, ["two", "one", "two"]);
assert.equal(button("Before / After"), undefined, "comparison belongs only in presentation");
await act(() => tree.root.findAllByType("ScrollView").find((s) => s.props.pagingEnabled).props.onContentSizeChange());
assert.equal(scrolls.at(-1).x, 800, "gallery layout must retain selected image");
await act(() => button("Present").props.onPress());
assert.equal(tree.root.findByType("DesignPresentation").props.initialIndex, 1);
await act(() => tree.root.findByType("DesignPresentation").props.onClose());
assert.equal(tree.root.findAllByType("DesignPresentation").length, 0);
await act(() => button("Tweak").props.onPress());
assert.equal(routes.at(-1).params.draftId, "saved");
await act(() => tree.unmount());
// Reopening a design opens on the render the ROW says is live, not on the
// first one. After a touch-up those differ, and landing on the first showed a
// different picture from the home card, the quote and the customer's page.
params = { sessionId: "saved", draftId: "", renderUrls: '["one","two"]', renderUrl: "two" };
saved.length = 0;
let reopened;
await act(() => { reopened = create(React.createElement(module.exports.default), {
  createNodeMock: (element) => element.type === "ScrollView" ? { scrollTo: () => {} } : {},
}); });
const counter = reopened.root.findAllByType("Text").map((n) => n.props.children).flat().join(" ").replace(/\s+/g, " ");
assert.ok(counter.includes("2 of 2"), `reopened on the live render, got: ${counter}`);
assert.deepEqual(saved, [], "opening on the live render is not a change to save");
await act(() => reopened.unmount());

console.log("Editor: row identity, Design navigation, touch-up draft retention, compare page restoration, presentation return and picked-render persistence pass.");
