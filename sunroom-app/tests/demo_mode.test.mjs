// Demo mode (constants/Brand.ts IS_DEMO): the catalog is renamed and
// re-priced, and nothing Champion-specific is offered. Run: node tests/demo_mode.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// Normalized: a Windows checkout is CRLF and the lifts below match on LF.
const read = (p) => readFileSync(join(APP_ROOT, p), "utf8").replace(/\r\n/g, "\n");

// LIFT demoName out of api.ts rather than mirroring it.
const api = read("services/api.ts");
const body = api.match(/export function demoName\(name: string\): string \{\n([\s\S]*?)\n\}/);
assert.ok(body, "demoName not found in services/api.ts");
assert.ok(!/[\x00-\x08]/.test(body[1]), "control character in demoName (a heredoc ate a \\b)");
const demoName = new Function("name", body[1]);

const catalog = JSON.parse(read("tests/fixtures/catalog.json"));
const names = [...(catalog.product_lines ?? []), ...(catalog.options ?? [])]
  .map((o) => o.name ?? o.product_name)
  .filter((n) => typeof n === "string")
  .map(demoName);

// THE PRICES. Lift demoPrices too and run it on the shape /catalog/full really
// sends (`product_lines`, not `products`): it used to rewrite a key the
// endpoint never returns, so the demo showed real product-line prices.
{
  const tables = api.slice(api.indexOf("const DEMO_LINE_PRICE"), api.indexOf("/**\n * Champion's own product names"));
  const fn = api.match(/export function demoPrices\(catalog: any\) \{\n([\s\S]*?)\n\}/);
  assert.ok(fn, "demoPrices not found in services/api.ts");
  const demoPrices = new Function("demoName",
    tables.replace(/: Record<string, number>/g, "") + "\nreturn function (catalog) {\n" + fn[1].replace(/\(p: any\)/g, "(p)").replace(/\(o: any\)/g, "(o)") + "\n};",
  )(demoName);
  const real = new Set([
    ...catalog.product_lines.map((p) => p.base_price),
  ]);
  const out = demoPrices(catalog);
  assert.equal(out.product_lines.length, catalog.product_lines.length, "the product lines must survive");
  for (const p of out.product_lines)
    assert.ok([15000, 22000, 29000, 20000].includes(p.base_price),
      `a real product-line price reached the demo: ${p.wall_system} ${p.base_price}`);
  assert.ok(catalog.product_lines.some((p) => !out.product_lines.some((q) => q.base_price === p.base_price)) || real.size === 0,
    "the demo line prices must differ from the real ones");
  for (const o of out.options)
    assert.ok([450, 45, 30, 250].includes(o.unit_price), `a real option price reached the demo: ${o.name}`);
}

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
assert.ok(/\{!IS_DEMO && \(\s*<Button\s+(?:size=\{[^}]*\}\s+)?label=\{\w+ \? "Contract" : "Export contract"\}/.test(quote), "contract button not gated");
assert.ok(/if \(IS_DEMO\) return;[\s\S]{0,160}?if \(!\(rebuiltTotal > 0\)\) return;/.test(quote),
  "quote would write a placeholder total onto a real row");
const nav = read("components/FlowNav.tsx");
assert.ok(/\{inline && !IS_DEMO && <ExamplesButton \/>\}/.test(nav), "Examples not gated");
assert.ok(/\{!IS_DEMO && <ExamplesRow/.test(nav), "phone menu's Examples not gated");
assert.ok(/isAdmin: !IS_DEMO &&/.test(read("contexts/Auth.tsx")), "demo mode can still be admin");

// The flag must be read AFTER its key is declared (a TDZ throw reads as "not demo").
const brand = read("constants/Brand.ts");
assert.ok(brand.indexOf("const DEMO_KEY") < brand.indexOf("readDemoFlag();"), "IS_DEMO reads DEMO_KEY before it exists");

console.log("demo_mode: ok");
