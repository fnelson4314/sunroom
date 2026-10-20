// Rep feedback: the sheet on Home and the owner's dashboard.
//   node tests/feedback.test.mjs
// The server owns identity and the admin gate (tests/test_feedback.py in the
// backend). What can go wrong HERE: the sheet starting to send who it is from
// (a field the server must be the only source of), the dashboard losing its
// admin check, or the Email button opening a broken address.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");

const screen = read("./app/feedback.tsx");
const sheet = read("./components/FeedbackSheet.tsx");
const home = read("./app/(tabs)/index.tsx");

// mailtoFor, lifted and run.
const start = screen.indexOf("export function mailtoFor");
const end = screen.indexOf("\n}\n", start) + 2;
const kinds = screen.match(/const KIND_LABEL = [^;]+;/)[0];
const js = ts.transpileModule(kinds + "\n" + screen.slice(start, end).replace("export ", ""), {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText;
const mailtoFor = new Function(js + "; return mailtoFor;")();

const m = mailtoFor({ submitter_email: "rep+1@x.com", kind: "bug", description: "a & b\nc?" });
assert.ok(m.startsWith("mailto:rep%2B1%40x.com?subject="), m);
const q = new URLSearchParams(m.split("?")[1]);
assert.equal(q.get("subject"), "Your bug suggestion for the sales app");
assert.ok(q.get("body").includes("> a & b\n> c?"), "the rep's words are quoted intact");
assert.equal(mailtoFor({ submitter_email: null, kind: "bug", description: "x" }), null,
  "no email, no Email button");

assert.ok(!/submitter|email:/i.test(sheet.slice(sheet.indexOf("submitFeedback({"), sheet.indexOf("context: appContext()"))),
  "the sheet must not send who it is from; the server takes that from the token");
assert.ok(/if \(!isAdmin\)/.test(screen), "the dashboard is admin-only on the client too");
assert.ok(home.includes("<FeedbackSheet") && home.includes("onFeedback={() => setFeedbackOpen(true)}"),
  "Home offers the sheet");

console.log("feedback: sheet on Home, no client-side identity, admin dashboard, mailto");
