/**
 * A LOCAL EDITOR FOR THE CONTRACT COORDINATES. No deploy, no app, no server.
 *
 *   npm run contract:edit        # writes the html and prints where
 *
 * Open the file it prints, drag a box or a line where it belongs, drag a
 * line's right edge to set its width, then press Copy and paste the block it
 * gives you over the matching entries in contractMap.ts.
 *
 * WHY THIS EXISTS. A coordinate in that map is a number nobody can check by
 * reading it: 138 and 153.5 look equally plausible and land two rows apart.
 * The loop before this was edit, re-export, deploy, look -- minutes per
 * nudge -- and CLAUDE.md records the same "both looked fine in the json"
 * failure twice on this one form. Here the page is under the target while
 * you move it.
 *
 * IT IS THE SAME GEOMETRY THE REVIEW SCREEN USES, copied from
 * ContractReview.tsx and pinned by `tests/contract.test.mjs`: a box is
 * TARGET_W x TARGET_H centred on its coordinate, and a line's box hangs from
 * a baseline at `size * 0.9` above the bottom. If those two ever drift, this
 * shows the rep something other than what he taps, which is worse than no
 * preview at all -- which is what the test is for.
 *
 * IT WRITES NOTHING BACK. Copy and paste is the whole handoff: a tool that
 * rewrites the map behind you can also rewrite the one coordinate you did not
 * mean to touch, and this file has no test guarding what it would write.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => readFileSync(join(root, "services/contract", f), "utf8");

const mapSrc = read("contractMap.ts");
const pageSrc = read("contractPage.ts");

/** The `x` of a `const NAME = ...` in a generated module. */
const constOf = (src, name, re) => {
  const m = new RegExp(`${name}\\s*=\\s*${re}`).exec(src);
  if (!m) throw new Error(`contractPage.ts: no ${name}`);
  return m[1];
};

/** Every page image, and the point size contractMap says each page is. */
const PNGS = [...pageSrc.matchAll(/png: "([A-Za-z0-9+/=]+)"/g)].map((m) => m[1]);
if (!PNGS.length) throw new Error("contractPage.ts: no page images");
const PAGES = [...mapSrc.matchAll(/\{ w: (\d+), h: (\d+) \}/g)]
  .slice(0, PNGS.length)
  .map((m) => ({ w: Number(m[1]), h: Number(m[2]) }));
if (PAGES.length !== PNGS.length) {
  throw new Error(`contractMap describes ${PAGES.length} pages, contractPage has ${PNGS.length}`);
}
const TARGET_W = Number(constOf(mapSrc, "TARGET_W", "([\\d.]+)"));
const TARGET_H = Number(constOf(mapSrc, "TARGET_H", "([\\d.]+)"));

/** Everything between `export const NAME = {` and its `} as const`. */
const block = (name) => mapSrc.split(`export const ${name}`)[1].split("} as const satisfies")[0];

const boxes = [...block("CHECKBOXES").matchAll(
  /"([\w.]+)":\s*\{\s*page:\s*(\d+),\s*x:\s*([\d.]+),\s*y:\s*([\d.]+)\s*\}/g,
)].map(([, id, page, x, y]) => ({ id, page: +page, x: +x, y: +y }));

const lines = [...block("TEXT_FIELDS").matchAll(
  /"([\w.]+)":\s*\{\s*page:\s*(\d+),\s*x:\s*([\d.]+),\s*y:\s*([\d.]+),\s*size:\s*(\d+),\s*w:\s*([\d.]+)/g,
)].map(([, id, page, x, y, size, w]) => ({ id, page: +page, x: +x, y: +y, size: +size, w: +w }));

const html = `<!doctype html>
<meta charset="utf-8">
<title>Contract coordinates</title>
<style>
  :root { --bg:#f4f4f2; --ink:#1b232e; --box:#c8102e; --line:#0b7a3b; --sel:#0a63c2; }
  * { box-sizing: border-box; }
  body { margin:0; font:13px/1.4 ui-sans-serif,system-ui,sans-serif; color:var(--ink);
         background:var(--bg); display:flex; height:100vh; overflow:hidden; }
  #pane { flex:1; overflow:auto; padding:16px; }
  #page { position:relative; transform-origin:0 0; box-shadow:0 2px 14px #0003; }
  #page img { display:block; width:100%; }
  .t { position:absolute; cursor:move; }
  .box { border:1.5px solid var(--box); background:#c8102e18; }
  .line { border:1.5px solid var(--line); background:#0b7a3b14; }
  .t.sel { outline:2px solid var(--sel); outline-offset:1px; z-index:5; }
  .t.moved { border-style:dashed; border-width:2px; }
  .grip { position:absolute; right:-4px; top:0; width:8px; height:100%;
          cursor:ew-resize; background:#0b7a3b55; }
  #side { width:330px; border-left:1px solid #0002; background:#fff;
          display:flex; flex-direction:column; }
  #side h1 { font-size:14px; margin:14px 14px 4px; }
  #side p, #side .row { margin:4px 14px; }
  #out { flex:1; margin:8px 14px 14px; padding:8px; font:11px/1.45 ui-monospace,monospace;
         white-space:pre; overflow:auto; border:1px solid #0002; border-radius:6px;
         background:#fafafa; }
  button { font:inherit; padding:5px 10px; border-radius:6px; border:1px solid #0003;
           background:#fff; cursor:pointer; }
  kbd { font:11px ui-monospace,monospace; background:#0001; padding:1px 4px; border-radius:3px; }
  .muted { color:#667; }
</style>
<div id="pane"><div id="page"><img id="sheet"></div></div>
<div id="side">
  <h1>Contract coordinates</h1>
  <p class="muted">Drag a target. Drag a green line's right edge for its width.
  <kbd>&larr;&uarr;&darr;&rarr;</kbd> nudges 0.5pt, with <kbd>shift</kbd> 0.1pt.
  <kbd>esc</kbd> deselects.</p>
  <div class="row">
    <button id="prev">&larr;</button>
    <span id="pageno" class="muted"></span>
    <button id="next">&rarr;</button>
  </div>
  <div class="row">
    <label>zoom <input id="zoom" type="range" min="1" max="5" step="0.25" value="2.5"></label>
    <span id="zoomv" class="muted"></span>
  </div>
  <div class="row">
    <button id="copy">Copy changed</button>
    <button id="reset">Reset all</button>
    <span id="count" class="muted"></span>
  </div>
  <div id="out">Nothing moved yet.</div>
</div>
<script>
const PAGES = ${JSON.stringify(PAGES)}, TW = ${TARGET_W}, TH = ${TARGET_H};
const PNGS = ${JSON.stringify(PNGS.map((p) => `data:image/png;base64,${p}`))};
const BOXES = ${JSON.stringify(boxes)}, LINES = ${JSON.stringify(lines)};
const ITEMS = [...LINES.map(l => ({ ...l, kind: "line" })),
               ...BOXES.map(b => ({ ...b, kind: "box" }))];   // lines paint first, as on the screen
const ORIG = new Map(ITEMS.map(i => [i.id, { ...i }]));
const page = document.getElementById("page"), out = document.getElementById("out");
const sheet = document.getElementById("sheet");
let scale = 2.5, sel = null, pg = 0;
let PAGE = PAGES[0];

// The SAME geometry as ContractReview.tsx, in points (the page div is scaled).
const put = (el, i) => {
  if (i.kind === "box") {
    el.style.left = (i.x - TW / 2) + "px";
    el.style.top = (PAGE.h - i.y - TH / 2) + "px";
    el.style.width = TW + "px";
    el.style.height = TH + "px";
  } else {
    el.style.left = i.x + "px";
    el.style.top = (PAGE.h - i.y - i.size * 0.9) + "px";
    el.style.width = i.w + "px";
    el.style.height = (i.size * 1.35) + "px";
  }
  const o = ORIG.get(i.id);
  el.classList.toggle("moved", i.x !== o.x || i.y !== o.y || i.w !== o.w);
  el.style.display = i.page === pg ? "" : "none";
};

// Which sheet is under the targets. Everything else is positioned in POINTS
// against the page div, so switching pages only changes the div's size, the
// image, and which targets are shown.
function showPage(n) {
  pg = Math.max(0, Math.min(PAGES.length - 1, n));
  PAGE = PAGES[pg];
  sheet.src = PNGS[pg];
  page.style.width = PAGE.w + "px";
  page.style.height = PAGE.h + "px";
  document.getElementById("pageno").textContent =
    "page " + (pg + 1) + " / " + PAGES.length;
  for (const i of ITEMS) put(els.get(i.id), i);
  applyZoom();
  report();
}

const round = (n) => Math.round(n * 10) / 10;
const els = new Map();
for (const i of ITEMS) {
  const el = document.createElement("div");
  el.className = "t " + i.kind;
  el.title = i.id;
  if (i.kind === "line") el.appendChild(Object.assign(document.createElement("div"), { className: "grip" }));
  page.appendChild(el);
  els.set(i.id, el);
  put(el, i);
  el.addEventListener("pointerdown", (e) => start(e, i, el, e.target.classList.contains("grip")));
}

function start(e, i, el, resizing) {
  e.preventDefault();
  select(i.id);
  const x0 = e.clientX, y0 = e.clientY, ix = i.x, iy = i.y, iw = i.w;
  const move = (ev) => {
    const dx = (ev.clientX - x0) / scale, dy = (ev.clientY - y0) / scale;
    if (resizing) i.w = Math.max(15, round(iw + dx));
    else { i.x = round(ix + dx); i.y = round(iy - dy); }   // y runs UP from the bottom
    put(el, i); report();
  };
  const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
}

function select(id) {
  sel = id;
  for (const [k, el] of els) el.classList.toggle("sel", k === id);
  report();
}

addEventListener("keydown", (e) => {
  if (e.key === "Escape") return select(null);
  if (!sel) return;
  const step = e.shiftKey ? 0.1 : 0.5;
  const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
  if (!d) return;
  e.preventDefault();
  const i = ITEMS.find(i => i.id === sel);
  i.x = round(i.x + d[0]); i.y = round(i.y + d[1]);
  put(els.get(sel), i); report();
});

function changed() {
  return ITEMS.filter(i => {
    const o = ORIG.get(i.id);
    return i.x !== o.x || i.y !== o.y || i.w !== o.w;
  });
}

// Printed exactly as contractMap.ts spells an entry, so it pastes straight in.
const asTs = (i) => i.kind === "box"
  ? \`  "\${i.id}": { page: \${i.page}, x: \${i.x}, y: \${i.y} },\`
  : \`  "\${i.id}": { page: \${i.page}, x: \${i.x}, y: \${i.y}, size: \${i.size}, w: \${i.w} },\`;

function report() {
  const c = changed();
  document.getElementById("count").textContent = c.length ? c.length + " changed" : "";
  out.textContent = c.length
    ? c.map(asTs).join("\\n")
    : (sel ? "Selected " + sel + " — nothing moved yet." : "Nothing moved yet.");
}

document.getElementById("copy").onclick = () =>
  navigator.clipboard.writeText(changed().map(asTs).join("\\n"));

document.getElementById("reset").onclick = () => {
  for (const i of ITEMS) { Object.assign(i, ORIG.get(i.id)); put(els.get(i.id), i); }
  report();
};

const zoom = document.getElementById("zoom");
const applyZoom = () => {
  scale = +zoom.value;
  page.style.transform = "scale(" + scale + ")";
  document.getElementById("pane").style.minHeight = (PAGE.h * scale + 32) + "px";
  page.parentElement.style.height = "";
  document.getElementById("zoomv").textContent = scale + "x";
};
zoom.oninput = applyZoom;
document.getElementById("prev").onclick = () => showPage(pg - 1);
document.getElementById("next").onclick = () => showPage(pg + 1);
showPage(0);
</script>
`;

const dest = join(root, "contract-editor.html");
writeFileSync(dest, html);
console.log(
  `${boxes.length} boxes + ${lines.length} lines -> ${dest}\n` +
    `open it, drag, then paste what Copy gives you into contractMap.ts`,
);
