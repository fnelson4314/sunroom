/**
 * Load the BUILT web bundle in a real browser and evaluate each screen's
 * module. Run from sunroom-app/ after `expo export`:
 *
 *   node scripts/smoke-web.mjs
 *
 * Why this exists: on 2026-09-17 the quote screen went WHITE in production.
 * TypeScript passed, all 37 checks passed, and `expo export` was clean — the
 * failure was a module-eval throw that only happens when a browser loads the
 * route. pdf-lib's ESM build default-imports `tslib`, tslib 2's CommonJS has no
 * default export, and Metro's interop handed it `undefined`:
 *
 *   TypeError: Cannot destructure property '__extends' of 'n.default'
 *
 * CLAUDE.md already said "a bundle succeeding does not mean the app runs — load
 * the page". Nothing enforced it. This does, and it catches the whole class:
 * any screen whose module throws on import, from any dependency.
 *
 * It does NOT need credentials. It requires the route MODULES directly through
 * Metro's registry, so the sign-in gate is not in the way — which is also why
 * this is not a substitute for actually using the app.
 */
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { createRequire } from "node:module";

// SMOKE_DIST checks another export the same way (the design preview's
// dist-preview, from scripts/preview-build.mjs).
const DIST = process.env.SMOKE_DIST || "dist-web";
// One distinctive literal per screen, used to locate its module in the bundle.
// A string that appears in exactly one file — if a marker stops matching, the
// screen was rewritten and the marker needs updating, which the script says.
const SCREENS = {
  quote: "Could not build the contract",
  configure: "auto-save skipped: refusing to overwrite draft",
  camera: "Failed to take photo:",
  editor: "Proposed design",
  generate: "startGeneration payload:",
  preview: "Check the design",
  home: "Search by customer or draft name",
  "ar-capture": "Measure the room in the yard with the camera.",
};

const MIME = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg",
  ".svg": "image/svg+xml", ".ttf": "font/ttf", ".woff2": "font/woff2",
};

function puppeteer() {
  // The renderer already has it; adding a second copy to the app for a dev
  // script is not worth ~300MB of node_modules.
  const req = createRequire(import.meta.url);
  const here = new URL(".", import.meta.url).pathname.replace(/^\/(\w:)/, "$1");
  for (const p of [
    "puppeteer",
    join(here, "..", "..", "sunroom-backend", "sunroom-3d", "node_modules", "puppeteer"),
  ]) {
    try { return req(p); } catch {}
  }
  return null;
}

const serve = () =>
  new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const path = decodeURIComponent(req.url.split("?")[0]);
      const file = join(DIST, path === "/" ? "index.html" : path);
      try {
        const body = await readFile(file);
        res.writeHead(200, { "Content-Type": MIME[extname(file)] ?? "application/octet-stream" });
        res.end(body);
      } catch {
        // SPA fallback, same as the host's rewrite.
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(await readFile(join(DIST, "index.html")));
      }
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });

const main = async () => {
  if (!existsSync(join(DIST, "index.html"))) {
    console.error(`${DIST}/index.html is missing — run the web export first.`);
    process.exit(1);
  }
  const pup = puppeteer();
  if (!pup) {
    console.error("SKIP: puppeteer not installed (the renderer usually has it).");
    process.exit(0);
  }
  const html = readFileSync(join(DIST, "index.html"), "utf8");
  const entry = html.match(/entry-[a-z0-9]+\.js/)?.[0];
  if (!entry) {
    console.error("Could not find the entry bundle in index.html");
    process.exit(1);
  }

  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await pup.launch({ args: ["--no-sandbox"] });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto(base, { waitUntil: "networkidle0", timeout: 90_000 });

  const results = await page.evaluate(
    async (entryFile, screens) => {
      const src = await fetch("/_expo/static/js/web/" + entryFile).then((r) => r.text());
      const out = {};
      for (const [name, marker] of Object.entries(screens)) {
        const i = src.indexOf(marker);
        if (i < 0) { out[name] = { status: "marker-missing" }; continue; }
        // The module id follows its factory: `},<id>,[`
        const id = src.slice(i, i + 80_000).match(/\},(\d+),\[/);
        if (!id) { out[name] = { status: "no-module-id" }; continue; }
        try {
          globalThis.__r(+id[1]);
          out[name] = { status: "ok", id: +id[1] };
        } catch (e) {
          out[name] = { status: "threw", id: +id[1], message: String(e && e.message) };
        }
      }
      return out;
    },
    entry,
    SCREENS,
  );

  const pdfProblems = await proposalPages(browser);
  await browser.close();
  server.close();

  let bad = pdfProblems.length;
  for (const p of pdfProblems) console.log(`FAIL   proposal PDF: ${p}`);
  if (!bad) console.log("ok     proposal PDF pages (fits, shrinks, splits)");
  for (const [name, r] of Object.entries(results)) {
    if (r.status === "ok") console.log(`ok     ${name} (module ${r.id})`);
    else if (r.status === "marker-missing" || r.status === "no-module-id") {
      // Not a failure of the app — a failure of this script to find it, which
      // still has to be loud or the screen is silently unchecked.
      console.log(`STALE  ${name}: ${r.status} — update its marker in this file`);
      bad++;
    } else {
      console.log(`FAIL   ${name}: ${r.message}`);
      bad++;
    }
  }
  for (const e of pageErrors) { console.log(`FAIL   page error: ${e}`); bad++; }
  console.log(
    bad === 0
      ? `\n${Object.keys(SCREENS).length} screens load in a real browser.`
      : `\n${bad} problem(s) — this is what a white screen looks like before it ships.`,
  );
  process.exit(bad === 0 ? 0 : 1);
};

/**
 * The proposal PDF's page 1 must never spill a sliver onto its own page
 * (2026-10-11: a 13-item quote printed the disclaimer alone on page 2, then
 * a blank rest of page, then financing). Prints the REAL template, lifted out
 * of quote.tsx, through Chrome's own print engine after the REAL
 * fitProposalPages. It lives here because this is the one check that already
 * has a browser, locally and in CI.
 */
async function proposalPages(browser) {
  const ts = createRequire(import.meta.url)("typescript");
  const tx = (code) => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const src = readFileSync("app/quote.tsx", "utf8");
  const a = src.indexOf("  const financeCardsHTML = ");
  const b = src.indexOf("  const handleThankYou = ");
  if (a < 0 || b < a) return ["could not find buildQuoteHTML in app/quote.tsx — update proposalPages()"];
  const tpl = tx(src.slice(a, b));
  const fit = tx(readFileSync("utils/proposalPages.ts", "utf8")).replace(/^export /gm, "");
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const photo = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1200"><rect width="1600" height="1200" fill="#89a"/></svg>');
  const vars = {
    Brand: { company: "BRAND", tagline: "t", promoName: "Promo", investName: "Invest", financeName: "Finance",
      primary: "#28579A", accent: "#B4562A", chrome: "#0B2142", factorLong: 0.011, factorShort: 0.02 },
    escapeHtml: esc, totalFormatted: "$77,705", quoteNumber: "Q-1", today: "October 11, 2026",
    customerName: "Terry and Melissa Dixon", customerEmail: "", customerPhone: "", widthFt: "10 ft", depthFt: "10 ft",
    heightFt: "7 ft", areaSqFt: 100, notes: "", fdPct: 20, yesPct: 10, deposit: 0, money: (n) => `$${Math.round(n)}`, fdSavings: 1,
    factoryDirectInvestment: 1, yesSavings: 1, totalInvestment: 1, amountFinanced: 1, fmtMoney: (n) => n.toFixed(2),
    OPT2_FACTOR: 0.02, OPT3_FACTOR: 0.011,
  };
  // rows -> [pages expected, how page 1 should get there]
  const cases = { 5: [2, "fits"], 13: [2, "shrinks"], 30: [3, "splits"] };
  const problems = [];
  for (const [rows, [want, how]] of Object.entries(cases)) {
    vars.breakdown = Array.from({ length: +rows }, (_, i) => (
      { name: `Wall A ${i + 1}`, detail: `120" x 84" -> 10 x 7 ft (70 sq ft)`, amount: 1000 + i }));
    const build = new Function(...Object.keys(vars), tpl + ";return buildQuoteHTML;")(...Object.values(vars));
    const page = await browser.newPage();
    await page.setContent(build(photo, photo), { waitUntil: "load" });
    const got = await page.evaluate(fit + `;fitProposalPages(document);
      document.querySelector(".page-cont") ? "splits"
        : document.querySelector(".page1").style.zoom ? "shrinks" : "fits"`);
    const pdf = Buffer.from(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
    const pages = (pdf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
    if (pages !== want || got !== how)
      problems.push(`${rows} line items printed ${pages} pages (${got}); expected ${want} (${how})`);
    await page.close();
  }
  return problems;
}

main().catch((e) => { console.error(e); process.exit(1); });
