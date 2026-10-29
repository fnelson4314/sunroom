// Number boxes select their whole value on a click or tab, and a mouse DRAG
// keeps exactly what was dragged over (user, 2026-10-20: dragging across a
// unit width "just moves the cursor"). Drives utils/selectAll.ts against a
// fake document.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const APP_ROOT = new URL("../", import.meta.url);
const src = readFileSync(new URL("./utils/selectAll.ts", APP_ROOT), "utf8");
const listeners = {};
const doc = { activeElement: null, addEventListener: (t, f) => (listeners[t] = f) };
const timers = [];
const mod = { exports: {} };
new Function("module", "exports", "require", "document", "setTimeout",
  ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText,
)(mod, mod.exports, () => ({ Platform: { OS: "web" } }), doc, (f) => timers.push(f));
const { selectAllOnFocus } = mod.exports;

const input = (start, end) => {
  const el = { selectionStart: start, selectionEnd: end, selected: false, select() { this.selected = true; } };
  doc.activeElement = el;
  return el;
};

// A click: mouse down, focus, mouse up with nothing selected -> select all.
let el = input(2, 2);
listeners.pointerdown({ pointerType: "mouse" });
selectAllOnFocus({ currentTarget: el });
assert.equal(timers.length, 0, "a mouse press never selects mid-press");
listeners.pointerup();
assert.ok(el.selected, "a click selects the whole number");

// A drag: the browser already selected part of it -> left alone.
el = input(0, 2);
listeners.pointerdown({ pointerType: "mouse" });
selectAllOnFocus({ currentTarget: el });
listeners.pointerup();
assert.ok(!el.selected, "a drag keeps what was dragged over");

// Tab or touch: selects at once.
el = input(0, 0);
listeners.pointerdown({ pointerType: "touch" });
selectAllOnFocus({ currentTarget: el });
timers.shift()();
assert.ok(el.selected, "touch focus selects everything");

// Every number box uses it rather than React Native's selectTextOnFocus.
for (const f of ["components/configure/WallBuilder.tsx", "components/configure/ScreenRoomBuilder.tsx", "components/configure/FrameWidthBox.tsx", "components/ui/FtInInput.tsx"]) {
  const s = readFileSync(new URL(f, APP_ROOT), "utf8");
  assert.ok(!/^\s*selectTextOnFocus\s*$/m.test(s), `${f}: a bare selectTextOnFocus fights a mouse drag`);
}
console.log("select all: a click selects the number, a drag keeps its own selection");
