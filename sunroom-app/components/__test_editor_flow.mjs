import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import { act, create } from "react-test-renderer";
import ts from "typescript";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../app/editor.tsx", import.meta.url), "utf8");
const code = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS,
} }).outputText;
const routes = [], scrolls = [], steps = [];
let draftId;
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
  };
  if (name === "expo-router") return {
    useLocalSearchParams: () => ({ sessionId: "saved", draftId: "", renderUrls: '["one","two"]' }),
    useNavigation: () => ({ setOptions() {} }), router: { replace: (r) => routes.push(r), back() {} },
  };
  if (name.includes("contexts/DesignSession")) return { useDesignSession: () => context };
  if (name.includes("services/api")) return {};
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
await act(() => tree.root.findAllByType("Pressable").find((p) => p.props.accessibilityLabel === "Select design image 2").props.onPress());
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
console.log("Editor: row identity, Design navigation, touch-up draft retention, compare page restoration and presentation return pass.");
