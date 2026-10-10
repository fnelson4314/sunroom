// Demo mode (constants/Brand.ts IS_DEMO): the catalog is renamed and
// re-priced, and nothing Champion-specific is offered. Run: node tests/demo_mode.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(APP_ROOT, p), "utf8");

// LIFT demoName out of api.ts rather than mirroring it.
const api = read("services/api.ts");
const body = api.match(/export function demoName\(name: string\): string \{\n([\s\S]*?)\n\}/);
assert.ok(body, "demoName not found in services/api.ts");
assert.ok(!/[\x00-\x08]/.test(body[1]), "control character in demoName (a heredoc ate a \\b)");
const demoName = new Function("name", body[1]);

const catalog = JSON.parse(read("tests/fixtures/catalog.json"));
const names = [...(catalog.products ?? []), ...(catalog.options ?? [])].map((o) => demoName(o.name));

for (const n of names) {
  assert.ok(!/champion|cambridge|\bG1\b|21-LE/i.test(n), `brand word survives in demo: ${n}`);
}

// The pricing matchers must still find the renamed rows, or the demo quote
// silently drops the entry door, the french door and the insulated gable glass.
const hook = read("hooks/useConfigureState.ts");
const single = /\(cambridge\|premium\) door single/i;
const double = /\(cambridge\|premium\) double door/i;
assert.ok(single.test(hook) && double.test(hook), "door matchers no longer accept the demo name");
assert.ok(names.some((n) => /(cambridge|premium) door single/i.test(n)), "no demo entry door row");
assert.ok(names.some((n) => /(cambridge|premium) double door/i.test(n)), "no demo french door row");
assert.ok(names.some((n) => n.includes("Gable or Wing Glass Comfort")), "no demo insulated gable row");
assert.ok(names.some((n) => /^4" White Insulated$/.test(n)), "G1 wall type not renamed cleanly");
// gableGlassTypeForWallType keys "insulated" on the wall type: the rename must keep it.
assert.ok(/l\.includes\("insulated"\)/.test(hook), "insulated wall types would lose insulated gable glass");

// Things that must not appear in demo mode at all.
const quote = read("app/quote.tsx");
assert.ok(/\{!IS_DEMO && \(\s*<Button\s+label="Export contract"/.test(quote), "contract button not gated");
assert.ok(/if \(IS_DEMO\) return;\s*if \(!\(rebuiltTotal > 0\)\) return;/.test(quote),
  "quote would write a placeholder total onto a real row");
assert.ok(/\{!IS_DEMO && <ExamplesButton \/>\}/.test(read("components/FlowNav.tsx")), "Examples not gated");
assert.ok(/isAdmin: !IS_DEMO &&/.test(read("contexts/Auth.tsx")), "demo mode can still be admin");

// The flag must be read AFTER its key is declared (a TDZ throw reads as "not demo").
const brand = read("constants/Brand.ts");
assert.ok(brand.indexOf("const DEMO_KEY") < brand.indexOf("readDemoFlag();"), "IS_DEMO reads DEMO_KEY before it exists");

console.log("demo_mode: ok");
