// DEVICE SWEEP (2026-12-11): every iPhone and iPad size we can name, in a
// browser, with each device's safe areas drawn in and optionally larger text.
// There is no iOS simulator on Linux (or Windows), so this is the next best
// thing: the web build at each device's exact size in points, the app's own
// fake safe areas (utils/devInsets.ts, `?insets=`), and iOS Dynamic Type
// emulated by scaling every px font-size and line-height except icon fonts
// (RN scales Text the same way; icons opt out with allowFontScaling={false}).
//
// It reports, per device and screen: text cut off with "…", text clipped by
// its box or off the side of the screen, buttons under the status bar /
// Dynamic Island / home bar, buttons below the screen with nothing to scroll,
// and buttons or text drawn on top of each other. A screenshot of each, with
// the status bar, island and home bar painted red, goes in <out>.
//
// Run (from sunroom-app):
//   MOCK_CATALOG=tests/fixtures/catalog.json MOCK_DRAFT=tests/fixtures/sample-draft.json node scripts/mock-api.mjs
//   EXPO_PUBLIC_FAKE_AR=1 npx expo export -p web --output-dir <web> --clear
//   (serve <web> on :8081 with a single-page fallback, e.g. `npx serve -s <web> -l 8081`)
//   node scripts/device-sweep.mjs <out> [devices|all] [screens|all] [text scales, e.g. 1,1.24,1.35]
// Device and screen names take a trailing * (ipad*). SWEEP_URL overrides the
// address. iOS text sizes: Large (default) 1, xLarge 1.12, xxLarge 1.24,
// xxxLarge 1.35. Display Zoom on a small iPhone is the 320-wide devices.
// Text the app pins with allowFontScaling={false} (the CHAMPION wordmark on
// sign-in and the quote) still grows here, so "truncated"/"clipped" on it at a
// larger scale is this emulation, not the app. Step names after a skipped step
// (no Roof) are off by one; the screenshots show which step it really is.
//
// THE APP'S FONT (SWEEP_FONT=app, 2026-12-14). The web build draws in Barlow;
// the iPhone/iPad app draws in Apple's system font, which is about 10% wider,
// so a plain sweep passes text that an iPhone cuts off ("Regenerate" beside a
// $13,223 total). With SWEEP_FONT=app the page gets a stand-in with Apple's
// own character widths (scripts/build-sweep-font.py, needs `pip install
// fonttools` and Inter) and Apple's size-dependent tracking as letter-spacing:
// strings come out 1% narrower to 10% wider than on the device. Sweep the app
// that way at every text size, and the web build without it at 1.
//
// Two screens need a second mock each, so what they change stays out of every
// other screen: `configure-filled` (every line item ticked and given 3-digit
// sizes, so totals run to six figures) on :8001 and `configure-existing` (an
// under-existing roof with gable or wings) on :8002:
//   MOCK_PORT=8001 MOCK_CATALOG=... MOCK_DRAFT=... node scripts/mock-api.mjs
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const APP_FONT = process.env.SWEEP_FONT === "app";

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const pick = (arg) => (arg && arg !== "all" ? arg.split(",") : null);
const onlyDev = pick(process.argv[3]);
const onlyScr = pick(process.argv[4]);
const scales = (process.argv[5] ?? "1").split(",").map(Number);
const BASE = process.env.SWEEP_URL ?? "http://localhost:8081";

// name, width, height, insets top,right,bottom,left. Every screen size Xcode
// 27 has a simulator for (the profiles' pixel size over their scale, read
// 2026-12-14), in points, upright and on its side (the app turns on a phone
// too: app.json orientation "default"), plus iPad windows and Display Zoom.
const DEVICES = [
  ["se1-zoom320", 320, 568, [20, 0, 0, 0]],
  ["mini-zoom320", 320, 693, [48, 0, 28, 0]],
  ["android360", 360, 780, [24, 0, 16, 0]],
  ["se375", 375, 667, [20, 0, 0, 0]],
  ["mini375", 375, 812, [50, 0, 34, 0]],
  ["i14-390", 390, 844, [47, 0, 34, 0]],
  ["i15-393", 393, 852, [59, 0, 34, 0]],
  ["i16pro-402", 402, 874, [62, 0, 34, 0]],
  ["xr-414", 414, 896, [48, 0, 34, 0]],
  ["plus-428", 428, 926, [47, 0, 34, 0]],
  ["promax-430", 430, 932, [59, 0, 34, 0]],
  ["promax-440", 440, 956, [62, 0, 34, 0]],
  ["i15-land", 852, 393, [0, 59, 21, 59]],
  ["se-land", 667, 375, [0, 0, 0, 0]],
  ["ipad97", 768, 1024, [20, 0, 0, 0]],
  ["ipad97-L", 1024, 768, [20, 0, 0, 0]],
  ["ipadmini", 744, 1133, [24, 0, 20, 0]],
  ["ipadmini-L", 1133, 744, [24, 0, 20, 0]],
  ["ipad102", 810, 1080, [20, 0, 0, 0]],
  ["ipad102-L", 1080, 810, [20, 0, 0, 0]],
  ["ipad11", 820, 1180, [24, 0, 20, 0]],
  ["ipad11-L", 1180, 820, [24, 0, 20, 0]],
  ["ipadpro11", 834, 1194, [24, 0, 20, 0]],
  ["ipadpro11-L", 1194, 834, [24, 0, 20, 0]],
  ["ipadpro13", 1024, 1366, [24, 0, 20, 0]],
  ["ipadpro13-L", 1366, 1024, [24, 0, 20, 0]],
  ["ipad13m4", 1032, 1376, [24, 0, 20, 0]],
  ["ipad13m4-L", 1376, 1032, [24, 0, 20, 0]],
  ["ipad-split", 507, 820, [24, 0, 20, 0]],
  ["ipad-split2", 694, 1024, [24, 0, 20, 0]],
  // Added 2026-12-14 from Xcode's device list.
  ["plus414-736", 414, 736, [20, 0, 0, 0]], //  6s/7/8 Plus
  ["air-420", 420, 912, [62, 0, 34, 0]], //     iPhone Air
  // iPhone Duo folds. Cover screen: the Simulator draws its status bar as a
  // column down the right side, so no top inset (read off a screenshot).
  ["duo-466", 466, 678, [0, 84, 34, 0]],
  // Inner screen, unfolded. simctl can't unfold it, so these insets are a guess.
  ["duo-inner", 669, 951, [44, 0, 20, 0]],
  ["duo-inner-L", 951, 669, [24, 0, 20, 0]],
  ["mini-land", 812, 375, [0, 50, 21, 50]], //  X/XS/11 Pro/12-13 mini on its side
  ["i14-land", 844, 390, [0, 47, 21, 47]],
  ["plus-land", 736, 414, [0, 0, 0, 0]],
  ["promax-land", 956, 440, [0, 62, 21, 62]],
  ["duo-land", 678, 466, [84, 0, 21, 0]],
  ["ipadminiA20", 756, 1158, [24, 0, 20, 0]], // iPad mini (A20 Pro)
  ["ipadminiA20-L", 1158, 756, [24, 0, 20, 0]],
  ["ipad105", 834, 1112, [20, 0, 0, 0]], //      iPad Air 3, iPad Pro 10.5
  ["ipad105-L", 1112, 834, [20, 0, 0, 0]],
  ["ipadpro11m4", 834, 1210, [24, 0, 20, 0]], // iPad Pro 11 (M4, M5)
  ["ipadpro11m4-L", 1210, 834, [24, 0, 20, 0]],
  // iPad windows: Slide Over, thirds and halves of a landscape 13", and a
  // free-size window (iPadOS 26 windows resize to anything).
  ["ipad-slideover", 320, 980, [24, 0, 20, 0]],
  ["ipad13-third", 375, 1024, [24, 0, 20, 0]],
  ["ipad13-half", 678, 1024, [24, 0, 20, 0]],
  ["ipad13-twothirds", 981, 1024, [24, 0, 20, 0]],
  ["ipad11-half-L", 590, 820, [24, 0, 20, 0]],
  ["ipad-window", 600, 700, [24, 0, 20, 0]],
].filter((d) => !onlyDev || onlyDev.some((o) => d[0] === o || (o.endsWith("*") && d[0].startsWith(o.slice(0, -1)))));

const D = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const wait = (page, ms = 900) => page.waitForTimeout(ms);
const tap = async (page, re, opts = {}) => {
  const loc = page.getByRole(opts.role ?? "button", { name: re }).first();
  await loc.click({ timeout: 4000 });
  await wait(page, opts.ms ?? 900);
};
const go = async (page, url, ms = 1600) => {
  await page.goto(BASE + url, { waitUntil: "networkidle", timeout: 25000 }).catch(() => {});
  await wait(page, ms);
};

// Each screen: [name, async (page) => {...}, followups?]
const SCREENS = [
  ["home", (p) => go(p, "/")],
  ["home-archived", async (p) => { await go(p, "/"); await tap(p, /^Archived/, { role: "tab" }); }],
  ["home-menu", async (p) => { await go(p, "/"); await tap(p, /^Menu$/); }],
  ["session", (p) => go(p, `/session/${D(1)}`)],
  ["session-draft", (p) => go(p, `/session/${D(4)}`)],
  ["camera", (p) => go(p, `/camera?draftId=${D(1)}`, 2500)],
  ["camera-new", (p) => go(p, `/camera`, 2000)],
  ["ar", (p) => go(p, `/ar-capture`, 2500)],
  ["configure", null], // expanded below into every step (CONFIGURE)
  ["editor", (p) => go(p, `/editor?sessionId=${D(1)}&renderUrl=${encodeURIComponent("http://localhost:8000/img/render-0.svg")}&draftId=${D(1)}`, 2500)],
  ["quote", (p) => go(p, `/quote?sessionId=${D(1)}&renderUrl=${encodeURIComponent("http://localhost:8000/img/render-0.svg")}&draftId=${D(1)}`, 2500)],
  ["generate", (p) => go(p, `/generate?sessionId=${D(6)}`, 2000)],
  ["watch", (p) => go(p, `/watch/${D(1)}`, 4000)],
  ["watch-override", async (p) => { await go(p, `/watch/${D(1)}`, 4000); await tap(p, /^Override/); }],
  ["feedback", (p) => go(p, `/feedback`)],
  ["admin", (p) => go(p, `/admin`)],
  ["login", (p) => go(p, `/login`)],
  ["photos", async (p) => { await go(p, `/configure?draftId=${D(1)}`, 2500); await openPhotos(p); }],
  ["definitions", async (p) => { await go(p, `/configure?draftId=${D(1)}`, 2500); await openFromBarOrMenu(p, /definitions/i); }],
  ["examples", async (p) => { await go(p, `/configure?draftId=${D(1)}`, 2500); await openFromBarOrMenu(p, /example/i); }],
  // MESSAGES (2026-12-15): the inbox screen and the bell's panel, as a rep
  // and as a manager. A manager is `?admin=1` (utils/devInsets.ts, honoured
  // only with sign-in off) plus a bearer whose payload says admin, which is how
  // the mock tells who is asking (mock-api.mjs `caller`). Both are dropped
  // after each screen (`asRep`).
  ["messages", (p) => go(p, `/messages?admin=0`)],
  ["messages-manager", (p) => asManager(p, () => go(p, `/messages?admin=1`))],
  ["messages-manager-thread", (p) => asManager(p, () => go(p, `/messages?admin=1&rep=dev-salesperson-1`))],
  ["bell", async (p) => { await go(p, "/?admin=0"); await tap(p, /^Messages/); }],
  ["bell-manager", (p) => asManager(p, async () => { await go(p, "/?admin=1"); await tap(p, /^Messages/); })],
  ["bell-manager-thread", (p) => asManager(p, async () => {
    await go(p, "/?admin=1");
    await tap(p, /^Messages/);
    await p.getByText("Frank", { exact: true }).first().click({ timeout: 4000 });
    await wait(p);
  })],
  // The step menu: a phone's (a tablet has the steps as tabs in the bar).
  ["flowmenu", async (p) => {
    await go(p, `/configure?draftId=${D(1)}`, 2500);
    if (!(await p.getByRole("button", { name: /Go to another step/ }).first().isVisible().catch(() => false))) throw new Error("SKIP");
    await openStepMenu(p);
  }],
  // Last: each talks to its own mock (CONFIGURE), and the app keeps the draft
  // it loaded, so nothing after them should open the configurator.
  ["configure-filled", null],
  ["configure-existing", null],
];

const MANAGER_TOKEN = `x.${Buffer.from(JSON.stringify({ sub: "boss-1", app_metadata: { role: "admin" } })).toString("base64url")}.x`;
const API = /^http:\/\/localhost:800\d\//;
async function asManager(p, fn) {
  await p.route(API, (r) => r.continue({ headers: { ...r.request().headers(), authorization: `Bearer ${MANAGER_TOKEN}` } }));
  await fn();
}
async function asRep(p) {
  await p.unroute(API).catch(() => {});
  await p.evaluate(() => sessionStorage.removeItem("fakeAdmin")).catch(() => {});
}
async function openPhotos(p) {
  const direct = p.getByRole("button", { name: /Photos for this design/ }).first();
  if (await direct.isVisible().catch(() => false)) return void (await direct.click(), await wait(p));
  await openStepMenu(p);
  await p.getByText(/^Photos/).first().click({ timeout: 4000 });
  await wait(p);
}
async function openFromBarOrMenu(p, re) {
  const b = p.getByRole("button", { name: re }).first();
  if (await b.isVisible().catch(() => false)) return void (await b.click(), await wait(p, 1200));
  await openStepMenu(p);
  await p.getByText(re).first().click({ timeout: 4000 });
  await wait(p, 1200);
}
async function openStepMenu(p) {
  const m = p.getByRole("button", { name: /Go to another step/ }).first();
  await m.click({ timeout: 4000 });
  await wait(p);
}

const CONFIG_STEPS = ["Setup", "Demo", "Concrete", "Deck", "Walls", "Roof", "Electrical", "Misc", "Summary"];

// Every option name in the mock's catalog: the line items' checkboxes are
// labelled with them (LineItemRow accessibilityLabel={name}).
const CATALOG = (() => {
  try {
    const path = process.env.MOCK_CATALOG ?? new URL("../tests/fixtures/catalog.json", import.meta.url);
    return new Set(JSON.parse(readFileSync(path, "utf8")).options.map((o) => o.name));
  } catch {
    return new Set();
  }
})();

// configure-filled: tick every line item on the step and type 888 in every
// number box: the widest 3 digits, and the inch boxes keep 2 (88), so every
// ft/in pair reads "888 ft 88 in" and totals run to eight figures. Ticks only
// what is not ticked, so it holds across devices.
async function fillStep(page) {
  await page.evaluate((names) => {
    for (const el of document.querySelectorAll('[role="checkbox"]')) {
      if (!names.includes(el.getAttribute("aria-label") ?? "") || el.getAttribute("aria-checked") === "true") continue;
      el.click();
    }
  }, [...CATALOG]);
  await wait(page, 700);
  const boxes = page.locator('input[inputmode="decimal"]:visible, input[inputmode="numeric"]:visible');
  const n = Math.min(await boxes.count(), 60);
  for (let i = 0; i < n; i++) {
    const box = boxes.nth(i);
    if (/^8+$/.test(await box.inputValue().catch(() => "8"))) continue;
    await box.fill("888", { timeout: 2000 }).catch(() => {});
  }
  await wait(page, 500);
}

// configure-existing: an under-existing roof with new gable or wings, the
// fields that say which height is which (2026-12-13).
async function existingSetup(page) {
  await page.getByText("Under Existing", { exact: true }).first().click({ timeout: 4000 });
  await wait(page, 900);
}
async function existingWalls(page, shot, prefix) {
  await page.getByText("Add gable or wing", { exact: true }).first().click({ timeout: 4000 });
  await wait(page, 900);
  for (const shape of [/^Studio/, /^Gable/]) {
    await page.getByRole("tab", { name: shape }).first().click({ timeout: 4000 });
    await wait(page, 700);
    const which = String(shape).includes("Gable") ? "gable" : "wings";
    const field = page.getByText(/^Height at the (gable's peak|top of the wings)$/).first();
    await field.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
    await wait(page, 300);
    await shot(`${prefix}-5-Walls-${which}`);
  }
}

// Through every step of the configurator: each step from the top and scrolled
// to its end, where the footer meets the content. `each(i)` runs on step i
// before its shots; `after(i)` after them.
async function walkConfigure(page, shot, report, prefix, { each, after } = {}) {
  await go(page, `/configure?draftId=${D(1)}`, 2500);
  for (let i = 0; i < CONFIG_STEPS.length; i++) {
    if (each) await each(i);
    await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
    await shot(`${prefix}-${i + 1}-${CONFIG_STEPS[i]}`);
    await page.evaluate(() => document.querySelectorAll("*").forEach((e) => { if (e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = e.scrollHeight; })).catch(() => {});
    await wait(page, 400);
    await shot(`${prefix}-${i + 1}-${CONFIG_STEPS[i]}-end`);
    if (after) await after(i);
    if (i < CONFIG_STEPS.length - 1) {
      const next = page.getByRole("button", { name: /^Next/ }).first();
      // A draft with no Roof step is one step shorter: Summary is last.
      if (!(await next.count())) break;
      await next.click({ timeout: 4000 }).catch(() => report(`Next from ${CONFIG_STEPS[i]}`));
      await wait(page, 1300);
    }
  }
}

// The configure screens and the mock each talks to (null: the sweep's own).
const CONFIGURE = {
  configure: { port: null },
  "configure-filled": { port: Number(process.env.SWEEP_FILLED_PORT ?? 8001) },
  "configure-existing": { port: Number(process.env.SWEEP_EXISTING_PORT ?? 8002) },
};

// The app's font in the page (SWEEP_FONT=app): Apple's widths from the font
// files, Apple's tracking for each element's size as letter-spacing. Runs in
// the page; `ls` is the widths file's per-weight [size, px] table.
function installAppFont({ ls, weights }) {
  const ALIASES = ["-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "Barlow", "System"];
  const ICON = /feather|ionicons|material|fontawesome|entypo|antdesign|octicons|simple-line/i;
  const css = weights
    .flatMap((w) => ALIASES.map((f) => `@font-face{font-family:"${f}";font-weight:${w};font-style:normal;src:url("/__sweep_font/${w}.otf") format("opentype");}`))
    .join("\n");
  const nearest = (w) => {
    const n = w === "normal" ? 400 : w === "bold" ? 700 : Number(w) || 400;
    return String(weights.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a), weights[0]));
  };
  const lsFor = (w, s) => {
    const t = ls[w];
    if (s <= t[0][0]) return t[0][1];
    for (let i = 1; i < t.length; i++)
      if (s <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (s - t[i - 1][0])) / (t[i][0] - t[i - 1][0]);
    const [b, vb] = t[t.length - 1];
    return (vb * s) / b;
  };
  const done = new WeakMap();
  const hasText = (el) => el.tagName === "INPUT" || el.tagName === "TEXTAREA" || [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
  // full: look at every element again (its size may have changed); else only
  // elements not yet done or whose letter-spacing React has since replaced.
  const sync = (full) => {
    for (const el of document.querySelectorAll("div, span, input, textarea")) {
      const rec = done.get(el);
      if (!full && rec && el.style.letterSpacing === rec.set) continue;
      if (!hasText(el)) continue;
      const cs = getComputedStyle(el);
      if (ICON.test(cs.fontFamily)) continue;
      const size = parseFloat(cs.fontSize);
      const w = nearest(cs.fontWeight);
      if (rec && el.style.letterSpacing === rec.set && rec.size === size && rec.w === w) continue;
      let base = rec && el.style.letterSpacing === rec.set ? rec.base : null;
      if (base == null) {
        base = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing) || 0;
        // A text inside a text inherits its parent's letter-spacing, the
        // tracking added here included: start from the parent's own instead.
        const parent = el.parentElement;
        const prec = parent && done.get(parent);
        if (prec && parent.style.letterSpacing === prec.set && !el.style.letterSpacing && getComputedStyle(parent).letterSpacing === cs.letterSpacing)
          base = prec.base;
      }
      el.style.letterSpacing = `${(base + lsFor(w, size)).toFixed(3)}px`;
      // Keep what the page reads back: it drops trailing zeros ("-0.240px" is
      // "-0.24px"), and comparing against the string written made every pass
      // add the tracking again, squeezing that text narrower than an iPhone
      // draws it (2026-12-14).
      done.set(el, { base, set: el.style.letterSpacing, size, w });
    }
  };
  window.__sweepFontSync = () => sync(true);
  const start = () => {
    const st = document.createElement("style");
    st.id = "__sweep-app-font";
    st.textContent = css;
    document.head.appendChild(st);
    // The app's own faces (utils/appFonts.web.ts) would win, coming later.
    const quiet = () => document.querySelectorAll("style[data-app-fonts]").forEach((s) => { if (s.textContent) s.textContent = ""; });
    quiet();
    new MutationObserver(quiet).observe(document.head, { childList: true });
    for (const w of weights) document.fonts.load(`${w} 16px "-apple-system"`);
    sync(false);
    setInterval(() => sync(false), 150);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}

// Emulated Dynamic Type: every px font-size / line-height in the page's CSS
// and inline styles times `s`, except icon fonts (allowFontScaling={false}).
function installScale(s) {
  if (s === 1) return;
  const ICON = /feather|ionicons|material|fontawesome|entypo|antdesign|octicons|simple-line/i;
  const rulesDone = new WeakSet();
  const inlineDone = new WeakMap();
  const scaleRule = (r) => {
    if (rulesDone.has(r)) return;
    rulesDone.add(r);
    if (r.cssRules) for (const c of r.cssRules) scaleRule(c);
    const st = r.style;
    if (!st) return;
    if (st.fontSize && st.fontSize.endsWith("px")) st.fontSize = parseFloat(st.fontSize) * s + "px";
    if (st.lineHeight && st.lineHeight.endsWith("px")) st.lineHeight = parseFloat(st.lineHeight) * s + "px";
  };
  const tick = () => {
    for (const sh of document.styleSheets) {
      let rs;
      try { rs = sh.cssRules; } catch { continue; }
      for (const r of rs) scaleRule(r);
    }
    for (const el of document.querySelectorAll("[style*='font-size']")) {
      const cur = el.style.fontSize;
      if (!cur.endsWith("px") || inlineDone.get(el) === cur) continue;
      const cs = getComputedStyle(el);
      if (ICON.test(cs.fontFamily)) { inlineDone.set(el, cur); continue; }
      el.style.fontSize = parseFloat(cur) * s + "px";
      if (el.style.lineHeight.endsWith("px")) el.style.lineHeight = parseFloat(el.style.lineHeight) * s + "px";
      inlineDone.set(el, el.style.fontSize);
    }
    // Icons drawn from a (now scaled) class: put them back.
    for (const el of document.querySelectorAll("div[dir], span[dir], div, span")) {
      if (el.dataset.unscaled || !el.firstChild || el.firstChild.nodeType !== 3) continue;
      const cs = getComputedStyle(el);
      if (!ICON.test(cs.fontFamily)) continue;
      el.dataset.unscaled = "1";
      if (inlineDone.has(el)) continue;
      el.style.fontSize = parseFloat(cs.fontSize) / s + "px";
      if (cs.lineHeight.endsWith("px")) el.style.lineHeight = parseFloat(cs.lineHeight) / s + "px";
    }
  };
  // A browser field is never narrower than about 20 characters of its font,
  // and scaled up that minimum widened Home to 413 on every phone. An iOS
  // text field has no such floor: it takes the width its row gives it.
  const fields = () => {
    const st = document.createElement("style");
    st.textContent = "input, textarea { min-width: 0 !important; }";
    document.head.appendChild(st);
  };
  const start = () => { fields(); tick(); setInterval(tick, 120); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
}

// The checks, in the page.
function detect([ins, VW]) {
  // The DEVICE's width, not innerWidth: a mobile page whose content overflows
  // widens its own layout viewport to fit it (744 -> 808), so measured against
  // innerWidth nothing was ever off the side. "Export PDF" off an iPad mini and
  // "In the yard" off a 320 phone both passed that way (2026-12-14).
  const W = VW, H = innerHeight;
  const pageW = Math.max(innerWidth, document.documentElement.scrollWidth);
  const wide = pageW > VW + 1 ? [{ kind: "page-wider", text: `${pageW} > ${VW}` }] : [];
  const [it, ir, ib, il] = ins;
  const issues = [];
  const txt = (el) => (el.getAttribute?.("aria-label") || el.innerText || el.value || el.placeholder || "").trim().replace(/\s+/g, " ").slice(0, 60);
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  // The part of an element not cut away by a scroller or a clipping box.
  const visRect = (el) => {
    const r = el.getBoundingClientRect();
    let L = r.left, T = r.top, R = r.right, B = r.bottom;
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
      const ar = a.getBoundingClientRect();
      if (cs.overflowX !== "visible") { L = Math.max(L, ar.left); R = Math.min(R, ar.right); }
      if (cs.overflowY !== "visible") { T = Math.max(T, ar.top); B = Math.min(B, ar.bottom); }
    }
    L = Math.max(L, 0); T = Math.max(T, 0); R = Math.min(R, W); B = Math.min(B, H);
    return R - L > 2 && B - T > 2 ? { L, T, R, B } : null;
  };
  // Topmost: the element (or its own child/parent) is what a tap at its visible centre hits.
  const top = (el) => {
    const v = visRect(el);
    if (!v) return false;
    const h = document.elementFromPoint((v.L + v.R) / 2, (v.T + v.B) / 2);
    return !!h && (h === el || el.contains(h) || h.contains(el));
  };
  const scCache = new Map();
  const inScroller = (el) => {
    if (scCache.has(el)) return scCache.get(el);
    const v = inScroller0(el);
    scCache.set(el, v);
    return v;
  };
  const inScroller0 = (el) => {
    for (let e = el.parentElement; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if ((/auto|scroll/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1) ||
          (/auto|scroll/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1)) return e;
    }
    return null;
  };
  const scrollerX = (el) => {
    for (let e = el.parentElement; e; e = e.parentElement) {
      const o = getComputedStyle(e).overflowX;
      if ((o === "auto" || o === "scroll") && e.scrollWidth > e.clientWidth + 1) return true;
    }
    return false;
  };
  const scrollerY = (el) => {
    for (let e = el.parentElement; e; e = e.parentElement) {
      const o = getComputedStyle(e).overflowY;
      if ((o === "auto" || o === "scroll") && e.scrollHeight > e.clientHeight + 1) return true;
    }
    return false;
  };
  // Leaf text: has its own non-blank text.
  const leaves = [...document.querySelectorAll("body *")].filter(
    (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && shown(el),
  );
  const ICON = /feather|ionicons|material|fontawesome|entypo|antdesign/i;
  for (const el of leaves) {
    const cs = getComputedStyle(el);
    if (ICON.test(cs.fontFamily)) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > H) continue; // off screen vertically: a scroll away
    if (!top(el)) continue;
    // 1. truncated ("Arch…") or clamped
    if ((cs.overflow !== "visible" || cs.textOverflow === "ellipsis") &&
        (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 3))
      issues.push({ kind: "truncated", text: txt(el), w: Math.round(r.width), need: el.scrollWidth });
    // 2. clipped by an ancestor that hides overflow
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const as = getComputedStyle(a);
      const ar = a.getBoundingClientRect();
      const hx = as.overflowX === "hidden" || as.overflowX === "clip";
      const hy = as.overflowY === "hidden" || as.overflowY === "clip";
      if (hx && (r.right > ar.right + 2 || r.left < ar.left - 2) && !scrollerX(el)) {
        issues.push({ kind: "clipped-x", text: txt(el), by: Math.round(Math.max(r.right - ar.right, ar.left - r.left)) });
        break;
      }
      if (hy && (r.bottom > ar.bottom + 2 || r.top < ar.top - 2) && ar.height > 0 && !(as.overflowY === "auto" || as.overflowY === "scroll")) {
        // a whole row scrolled out of a clipped box is fine; half a line is not
        if (r.top < ar.bottom - 2 && r.bottom > ar.top + 2) {
          issues.push({ kind: "clipped-y", text: txt(el), by: Math.round(Math.max(r.bottom - ar.bottom, ar.top - r.top)) });
          break;
        }
      }
    }
    // 3. off the side of the screen
    if ((r.right > W + 1 || r.left < -1) && !scrollerX(el))
      issues.push({ kind: "offscreen-x", text: txt(el), right: Math.round(r.right), W });
  }
  // Controls
  const ctrls = [...document.querySelectorAll("[role=button],[role=tab],[role=link],a,button,input,textarea,[role=switch],[role=checkbox]")]
    .filter((el) => shown(el) && top(el));
  for (const el of ctrls) {
    const r0 = el.getBoundingClientRect();
    const v = visRect(el);
    const r = { left: v.L, top: v.T, right: v.R, bottom: v.B, width: v.R - v.L, height: v.B - v.T };
    if (r0.height > H * 0.6 || r.width > W * 0.98 && r.height > 200) continue; // a backdrop / whole card
    // 4. under the status bar / island, the home bar, or a notch side
    const band = (it && r.top < it - 2 && r.bottom > 2 ? "top" : null) ||
      (ib && r.bottom > H - ib + 2 && r.top < H - 2 ? "bottom" : null) ||
      (il && r.left < il - 2 ? "left" : null) || (ir && r.right > W - ir + 2 ? "right" : null);
    if (band) issues.push({ kind: "under-" + band + (inScroller(el) ? "-scrolling" : ""), text: txt(el) });
    // 5. below the bottom of the screen with nothing to scroll
    if (r0.top > H - 4 && !scrollerY(el)) issues.push({ kind: "below-screen", text: txt(el) });
    if ((r0.right > W + 1 || r0.left < -1) && !scrollerX(el)) issues.push({ kind: "ctrl-offscreen-x", text: txt(el), right: Math.round(r.right), W });
  }
  // 6. controls on top of each other
  const R = new Map();
  const rect = (el) => R.get(el) ?? (R.set(el, el.getBoundingClientRect()), R.get(el));
  for (let i = 0; i < ctrls.length; i++)
    for (let j = i + 1; j < ctrls.length; j++) {
      const a = ctrls[i], b = ctrls[j];
      const ra = rect(a), rb = rect(b);
      const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (ox > 3 && oy > 3 && !a.contains(b) && !b.contains(a) && inScroller(a) === inScroller(b)) {
        const small = Math.min(ra.width * ra.height, rb.width * rb.height);
        if ((ox * oy) / small > 0.15) issues.push({ kind: "overlap", text: `${txt(a)} | ${txt(b)}` });
      }
    }
  // 7. text on top of text (titles running under buttons)
  const ts = leaves.filter((el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < H && !ICON.test(getComputedStyle(el).fontFamily) && top(el); });
  for (let i = 0; i < ts.length; i++)
    for (let j = i + 1; j < ts.length; j++) {
      const a = ts[i], b = ts[j];
      const ra = rect(a), rb = rect(b);
      const ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (ox > 4 && oy > 4 && !a.contains(b) && !b.contains(a) && inScroller(a) === inScroller(b)) issues.push({ kind: "text-overlap", text: `${txt(a)} | ${txt(b)}` });
    }
  // de-dup
  const seen = new Set();
  return wide.concat(issues).filter((i) => {
    const k = i.kind + i.text;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function paintInsets(page, ins) {
  await page.evaluate(([t, rt, bt, l]) => {
    document.querySelectorAll(".__inset").forEach((e) => e.remove());
    const add = (css) => { const d = document.createElement("div"); d.className = "__inset"; d.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;background:rgba(255,0,0,.25);" + css; document.body.appendChild(d); };
    if (t) add(`top:0;left:0;right:0;height:${t}px`);
    if (bt) add(`bottom:0;left:0;right:0;height:${bt}px`);
    if (l) add(`top:0;bottom:0;left:0;width:${l}px`);
    if (rt) add(`top:0;bottom:0;right:0;width:${rt}px`);
    if (t >= 47) add(`top:11px;left:50%;width:124px;margin-left:-62px;height:36px;border-radius:18px;background:#000`);
  }, ins);
}

// The report is saved after every device, with the devices done so far, so a
// run that is stopped picks up where it was when started again with the same
// <out> (delete <out>/done.json to start over).
const reportPath = `${out}/report.json`;
const donePath = `${out}/done.json`;
const done = new Set(existsSync(donePath) ? JSON.parse(readFileSync(donePath, "utf8")) : []);
const report = done.size ? JSON.parse(readFileSync(reportPath, "utf8")).filter((r) => done.has(`${r.dev}@${r.s}`)) : [];
// SWEEP_FONT=app: the stand-in font, built from the measured widths.
let fontFiles = null;
let fontArgs = null;
if (APP_FONT) {
  const dir = `${out}/_font`;
  execFileSync("python3", [new URL("./build-sweep-font.py", import.meta.url).pathname, dir], { stdio: "ignore" });
  const W = JSON.parse(readFileSync(new URL("./device-sweep-apple-widths.json", import.meta.url), "utf8"));
  const weights = Object.keys(W.weights).map(Number);
  fontFiles = Object.fromEntries(weights.map((x) => [x, readFileSync(`${dir}/sweep-app-${x}.otf`)]));
  const ls = Object.fromEntries(Object.entries(W.weights).map(([x, v]) => [x, Object.entries(v.ls).map(([k, [px]]) => [Number(k), px]).sort((a, c) => a[0] - c[0])]));
  fontArgs = { ls, weights };
}
const b = await chromium.launch();
for (const s of scales)
  for (const [dev, w, h, ins] of DEVICES) {
    if (done.has(`${dev}@${s}`)) continue;
    const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await ctx.addInitScript(installScale, s);
    if (APP_FONT) {
      await ctx.route("**/__sweep_font/*.otf", (r) => r.fulfill({ body: fontFiles[r.request().url().match(/(\d+)\.otf$/)[1]], contentType: "font/otf" }));
      await ctx.addInitScript(installAppFont, fontArgs);
    }
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report.push({ dev, s, screen: "?", kind: "pageerror", text: String(e).slice(0, 120) }));
    // fontScale: what a phone reports at that text size (utils/devInsets.ts).
    await page.goto(`${BASE}/?insets=${ins.join(",")}&fontScale=${s}`, { waitUntil: "networkidle" }).catch(() => {});
    const shot = async (name) => {
      if (APP_FONT) {
        await page.evaluate(() => document.fonts.ready.then(() => window.__sweepFontSync?.())).catch(() => {});
        await wait(page, 120);
      }
      let issues = [];
      try { issues = await page.evaluate(detect, [ins, w]); } catch (e) { issues = [{ kind: "detect-failed", text: String(e).slice(0, 80) }]; }
      for (const i of issues) report.push({ dev, s, screen: name, ...i });
      await paintInsets(page, ins).catch(() => {});
      await page.screenshot({ path: `${out}/${name}__${dev}${s !== 1 ? "__x" + s : ""}.png` }).catch(() => {});
    };
    for (const [name, fn] of SCREENS) {
      if (onlyScr && !onlyScr.some((o) => name === o || (o.endsWith("*") && name.startsWith(o.slice(0, -1))))) continue;
      try {
        if (CONFIGURE[name]) {
          const { port } = CONFIGURE[name];
          const fail = (text) => report.push({ dev, s, screen: name, kind: "nav-failed", text });
          if (port) await page.route(/^http:\/\/localhost:8000\//, (r) => r.continue({ url: r.request().url().replace("localhost:8000", `localhost:${port}`) }));
          try {
            if (name === "configure-filled") {
              await walkConfigure(page, shot, fail, name, { each: (i) => (i >= 1 && i <= 7 ? fillStep(page) : null) });
            } else if (name === "configure-existing") {
              await walkConfigure(page, shot, fail, name, {
                each: (i) => (i === 0 ? existingSetup(page) : null),
                after: (i) => (CONFIG_STEPS[i] === "Walls" ? existingWalls(page, shot, name) : null),
              });
            } else {
              await walkConfigure(page, shot, fail, name);
            }
          } finally {
            if (port) await page.unroute(/^http:\/\/localhost:8000\//);
          }
          continue;
        }
        await fn(page);
        await shot(name);
      } catch (e) {
        if (e?.message === "SKIP") continue;
        report.push({ dev, s, screen: name, kind: "nav-failed", text: String(e.message ?? e).split("\n")[0].slice(0, 100) });
        await shot(name + "-FAILED").catch(() => {});
      }
      // Close any open sheet so the next screen starts clean.
      await page.keyboard.press("Escape").catch(() => {});
      await asRep(page);
    }
    await ctx.close();
    done.add(`${dev}@${s}`);
    writeFileSync(reportPath, JSON.stringify(report, null, 1));
    writeFileSync(donePath, JSON.stringify([...done]));
  }
await b.close();
writeFileSync(reportPath, JSON.stringify(report, null, 1));
const by = {};
for (const r of report) (by[`${r.kind}`] ??= []).push(r);
for (const [k, v] of Object.entries(by)) console.log(k, v.length);
