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
const source = readFileSync(new URL("./components/configure/SaveDraftModal.tsx", APP_ROOT), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS,
} }).outputText;
const module = { exports: {} };
new Function("require", "module", "exports", compiled)((name) => {
  if (name === "react-native") return {
    ActivityIndicator: "Loading", Image: "Image", Modal: "Modal", Text: "Text", View: "View", TextInput:"TextInput", Pressable:"Pressable",
    StyleSheet: { create: (s) => s, absoluteFillObject: {} },
    PanResponder: { create: (handlers) => ({ panHandlers: handlers }) },
  };
  if (name === "react-native-safe-area-context") return { SafeAreaView: "SafeAreaView" };
  if (name.includes("ui/Button")) return { default: "Button" };
  if (name.includes('ui/Icon')) return {default:'Icon'};
  if (name.includes("constants/")) return { Space: {}, FontSize: {}, LineHeight:{}, leading:()=>16, Hairline:{}, Radius:{}, Shadow:{}, Colors:{text:{}} };
  return require(name);
}, module, module.exports);
const SaveModal=module.exports.default;
let saves=0,cancels=0,tree;
const props={visible:true,initialName:'Home',isSaving:false,onSave:()=>saves++,onCancel:()=>cancels++};
await act(()=>{tree=create(React.createElement(SaveModal,props));});
await act(()=>tree.root.findByType('TextInput').props.onSubmitEditing());
assert.equal(saves,1);
await act(()=>tree.update(React.createElement(SaveModal,{...props,isSaving:true})));
assert.equal(tree.root.findByType('TextInput').props.editable,false);
await act(()=>tree.root.findByType('TextInput').props.onSubmitEditing());
await act(()=>tree.root.findByType('Modal').props.onRequestClose());
assert.equal(saves,1);
assert.equal(cancels,0);
await act(()=>tree.update(React.createElement(SaveModal,props)));
await act(()=>tree.root.findByType('Modal').props.onRequestClose());
assert.equal(cancels,1);
await act(()=>tree.unmount());
console.log('Save dialog: Enter blocked during save, name protected, dismiss blocked while saving and restored afterward.');
