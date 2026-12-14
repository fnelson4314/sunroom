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
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const pick = (arg) => (arg && arg !== "all" ? arg.split(",") : null);
const onlyDev = pick(process.argv[3]);
const onlyScr = pick(process.argv[4]);
const scales = (process.argv[5] ?? "1").split(",").map(Number);
const BASE = process.env.SWEEP_URL ?? "http://localhost:8081";

// name, width, height, insets top,right,bottom,left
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
  ["configure", null], // expanded below into every step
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
  // The step menu: a phone's (a tablet has the steps as tabs in the bar).
  ["flowmenu", async (p) => {
    await go(p, `/configure?draftId=${D(1)}`, 2500);
    if (!(await p.getByRole("button", { name: /Go to another step/ }).first().isVisible().catch(() => false))) throw new Error("SKIP");
    await openStepMenu(p);
  }],
];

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
  const start = () => { tick(); setInterval(tick, 120); };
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

const report = [];
const b = await chromium.launch();
for (const s of scales)
  for (const [dev, w, h, ins] of DEVICES) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await ctx.addInitScript(installScale, s);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => report.push({ dev, s, screen: "?", kind: "pageerror", text: String(e).slice(0, 120) }));
    // fontScale: what a phone reports at that text size (utils/devInsets.ts).
    await page.goto(`${BASE}/?insets=${ins.join(",")}&fontScale=${s}`, { waitUntil: "networkidle" }).catch(() => {});
    const shot = async (name) => {
      let issues = [];
      try { issues = await page.evaluate(detect, [ins, w]); } catch (e) { issues = [{ kind: "detect-failed", text: String(e).slice(0, 80) }]; }
      for (const i of issues) report.push({ dev, s, screen: name, ...i });
      await paintInsets(page, ins).catch(() => {});
      await page.screenshot({ path: `${out}/${name}__${dev}${s !== 1 ? "__x" + s : ""}.png` }).catch(() => {});
    };
    for (const [name, fn] of SCREENS) {
      if (onlyScr && !onlyScr.some((o) => name === o || (o.endsWith("*") && name.startsWith(o.slice(0, -1))))) continue;
      try {
        if (name === "configure") {
          await go(page, `/configure?draftId=${D(1)}`, 2500);
          for (let i = 0; i < CONFIG_STEPS.length; i++) {
            await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
            await shot(`configure-${i + 1}-${CONFIG_STEPS[i]}`);
            // scrolled to the end of the step, where the footer meets the content
            await page.evaluate(() => document.querySelectorAll("*").forEach((e) => { if (e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = e.scrollHeight; })).catch(() => {});
            await wait(page, 400);
            await shot(`configure-${i + 1}-${CONFIG_STEPS[i]}-end`);
            if (i < CONFIG_STEPS.length - 1) {
              const next = page.getByRole("button", { name: /^Next/ }).first();
              // A draft with no Roof step is one step shorter: Summary is last.
              if (!(await next.count())) break;
              await next.click({ timeout: 4000 }).catch(() => report.push({ dev, s, screen: "configure", kind: "nav-failed", text: `Next from ${CONFIG_STEPS[i]}` }));
              await wait(page, 1300);
            }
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
    }
    await ctx.close();
  }
await b.close();
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
const by = {};
for (const r of report) (by[`${r.kind}`] ??= []).push(r);
for (const [k, v] of Object.entries(by)) console.log(k, v.length);
