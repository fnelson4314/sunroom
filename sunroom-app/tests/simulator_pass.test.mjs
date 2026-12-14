// What the iOS Simulator pass on the Mac found (2026-12-14) that the browser
// sweep could not: the real keyboard, and the step rail on a real launch.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

// A ticked item's quantity takes the focus when the rep ticks it, not every
// time a step opens with a ticked item whose quantity is still empty (the
// keyboard covered half of Electrical on an iPhone SE).
const row = read("components/configure/LineItemRow.tsx");
assert.match(row, /const wasChecked = useRef\(isChecked\);/, "remembers whether it was ticked when it mounted");
assert.match(row, /const justTicked = isChecked && !wasChecked\.current;/, "ticked on this render");
assert.match(row, /autoFocus=\{justTicked && quantity === ""\}/, "focus only on a fresh tick");
assert.ok(!/autoFocus=\{quantity === ""\}/.test(row), "no focus just for an empty quantity");

console.log("simulator pass: quantity focus only on a fresh tick");

// Storage's refusal reads as something the rep can act on, not raw JSON.
const api = read("services/api.ts");
assert.match(api, /throw new Error\(photoUploadError\(uploadResponse\.status, await uploadResponse\.text\(\)\)\)/, "upload errors go through photoUploadError");
{
  const ts = (await import("node:module")).createRequire(import.meta.url)("typescript");
  const start = api.indexOf("export function photoUploadError");
  const src = api.slice(start, api.indexOf("\n}\n", start) + 3);
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  const { photoUploadError } = await import(`data:text/javascript,${encodeURIComponent(js)}`);
  const rls = '{"statusCode":"403","error":"Unauthorized","message":"new row violates row-level security policy","code":"AccessDenied"}';
  assert.strictEqual(photoUploadError(400, rls), "Photo upload failed: the upload was refused. Sign out and back in, then try again.");
  assert.strictEqual(photoUploadError(401, ""), "Photo upload failed: the upload was refused. Sign out and back in, then try again.");
  assert.strictEqual(photoUploadError(413, '{"statusCode":"413","error":"Payload too large","message":"The object exceeded the maximum allowed size"}'),
    "Photo upload failed: The object exceeded the maximum allowed size");
  assert.strictEqual(photoUploadError(502, "Bad gateway"), "Photo upload failed: Bad gateway");
  assert.strictEqual(photoUploadError(500, ""), "Photo upload failed: error 500");
}
console.log("simulator pass: a refused photo upload says what to do");
