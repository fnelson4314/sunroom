#!/usr/bin/env node
/**
 * A stand-in backend for looking at the UI. NOT for testing logic.
 *
 *   node scripts/mock-api.mjs            # listens on :8000, the app's default
 *   EXPO_PUBLIC_API_URL unset, `npm run web`, and every screen has data.
 *
 * It is also the backend of the design PREVIEW deploy (scripts/preview-build.mjs),
 * where it runs as one serverless function under /api. That deploy never talks
 * to the real API: a preview that could read customers' sessions would need the
 * real API to trust a new origin, and one that writes would be writing rows.
 *
 * Why it exists: the real API needs Supabase, Redis, Celery and the renderer,
 * and a design pass needs none of that. It needs a list with a dozen sessions
 * in every state, a catalog, and a render to hang the editor and quote on, so
 * a screenshot of a screen shows the screen and not its empty state.
 *
 * The catalog is the checked-in test fixture. Renders are SVG "photos" drawn
 * here, so nothing customer-owned is ever needed to run it. Writes are kept in
 * memory: a draft saved through the configurator comes back when it is opened.
 */
import http from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.MOCK_PORT || 8000);
const catalog = JSON.parse(
  readFileSync(
    process.env.MOCK_CATALOG ?? new URL("../tests/fixtures/catalog.json", import.meta.url),
    "utf8",
  ),
);

// The fixture is trimmed to what pricing reads, so it has no display names.
const LINE_NAMES = {
  "2_inch": ['2" Screen Room', "Aluminum screen walls on a kneewall"],
  "4_inch": ['4" Three Season', "Single-pane glass, insulated frame"],
  "6_inch": ['6" Four Season', "Insulated glass for year-round use"],
};
for (const pl of catalog.product_lines) {
  const [name, desc] = LINE_NAMES[pl.wall_system] ?? [pl.wall_system, null];
  pl.product_name ??= name;
  pl.description ??= desc;
}

// ...nor the sort_order the wall builder groups wall types by (2" 1-2,
// 4" 3-8, 6" 9-10, add-ons above 10).
const WALL_ORDER = [
  '2" Screen Wall Tan/Bronze', '2" Screen Wall White',
  '4" White Convertible Screen Room', '4" Tan/Bronze Convertible Screen Room',
  '4" White Single Pane', '4" Tan/Bronze Single Pane',
  '4" White G1 Insulated', '4" Tan/Bronze G1 Insulated',
  '6" White All-Season Vinyl', '6" Tan All-Season Vinyl',
];
// Roof types are the same: Step6Roof treats sort_order 1-8 as the ROOF TYPE
// and anything above as an add-on, so without this every roof type landed under
// Roof Add-Ons and the Roof Type grid sat empty. The live catalog's order.
const ROOF_ORDER = [
  'Roof 4" White Studio', 'Roof 4" White Gable',
  'Roof 6" White Studio', 'Roof 6" White Gable',
  'Roof 4" Tan Studio', 'Roof 4" Tan Gable',
  'Roof 6" Tan Studio', 'Roof 6" Tan Gable',
];
for (const o of catalog.options) {
  if (o.sort_order != null) continue;
  const order = o.category === "roof_type" ? ROOF_ORDER : WALL_ORDER;
  const i = order.indexOf(o.name);
  o.sort_order = i >= 0 ? i + 1 : 50;
}

// Where image links point. Locally the server's own origin; in the preview
// deploy the function's path, so the links are same-origin.
const HOST = process.env.MOCK_BASE ?? `http://localhost:${PORT}`;
const day = 86_400_000;
const now = Date.now();

// ── Sample house "photos" ───────────────────────────────────────────────────
// One parametric SVG, varied by seed, so a list of a dozen designs does not
// show the same picture twelve times.
const SIDING = ["#d9d2c3", "#c9cfd4", "#e4ddd0", "#b9c2b4", "#d6c8b4", "#cfd6dc"];
const TRIM = ["#ffffff", "#f3f0ea", "#ffffff", "#ece8e0"];
const SKY = [["#9cc3e6", "#e3eef7"], ["#a9c8e0", "#f0f4f6"], ["#8fb8dd", "#dfeaf3"], ["#b8cfe0", "#eef2f4"]];

function housePhoto(seed, { sunroom = true, frame = "#f4f4f2" } = {}) {
  const s = SIDING[seed % SIDING.length];
  const t = TRIM[seed % TRIM.length];
  const [sky1, sky2] = SKY[seed % SKY.length];
  const lawn = seed % 2 ? "#6f8f4e" : "#7a9a55";
  const courses = Array.from({ length: 22 }, (_, i) =>
    `<line x1="120" y1="${240 + i * 9}" x2="900" y2="${240 + i * 9}" stroke="#000" stroke-opacity="0.06"/>`,
  ).join("");
  const room = sunroom
    ? `<g>
        <polygon points="300,420 760,420 800,392 260,392" fill="#e9e6df"/>
        <rect x="300" y="420" width="460" height="190" fill="#2c3a44" fill-opacity="0.55"/>
        ${Array.from({ length: 6 }, (_, i) => `<rect x="${300 + i * 76.6}" y="420" width="10" height="190" fill="${frame}"/>`).join("")}
        <rect x="750" y="420" width="10" height="190" fill="${frame}"/>
        <rect x="300" y="420" width="460" height="10" fill="${frame}"/>
        <rect x="300" y="560" width="460" height="50" fill="${frame}" fill-opacity="0.92"/>
        <polygon points="760,420 860,380 860,560 760,610" fill="#273540" fill-opacity="0.5"/>
        <polygon points="760,420 860,380 860,390 760,430" fill="${frame}"/>
        <polygon points="760,560 860,520 860,560 760,610" fill="${frame}" fill-opacity="0.9"/>
        <rect x="300" y="420" width="460" height="190" fill="url(#glare)"/>
      </g>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="768" viewBox="0 0 1024 768" preserveAspectRatio="xMidYMid slice">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky1}"/><stop offset="1" stop-color="${sky2}"/></linearGradient>
    <linearGradient id="lawn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${lawn}"/><stop offset="1" stop-color="#4f6a35"/></linearGradient>
    <linearGradient id="glare" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.28"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="0.12"/></linearGradient>
    <radialGradient id="tree" cx="0.5" cy="0.4" r="0.6"><stop offset="0" stop-color="#5d7d45"/><stop offset="1" stop-color="#34502a"/></radialGradient>
  </defs>
  <rect width="1024" height="768" fill="url(#sky)"/>
  <ellipse cx="${80 + (seed * 37) % 120}" cy="420" rx="120" ry="170" fill="url(#tree)"/>
  <ellipse cx="${940 - (seed * 23) % 90}" cy="380" rx="110" ry="190" fill="url(#tree)" opacity="0.92"/>
  <polygon points="90,240 512,${70 + (seed % 3) * 18} 934,240" fill="#4a4d52"/>
  <polygon points="90,240 512,${70 + (seed % 3) * 18} 934,240" fill="#000" fill-opacity="0.08"/>
  <rect x="120" y="236" width="780" height="8" fill="${t}"/>
  <rect x="120" y="244" width="780" height="380" fill="${s}"/>
  ${courses}
  <rect x="170" y="290" width="90" height="120" fill="#34434f"/><rect x="170" y="290" width="90" height="120" fill="none" stroke="${t}" stroke-width="8"/>
  <rect x="770" y="290" width="90" height="120" fill="#34434f"/><rect x="770" y="290" width="90" height="120" fill="none" stroke="${t}" stroke-width="8"/>
  <rect x="470" y="270" width="84" height="100" fill="#34434f"/><rect x="470" y="270" width="84" height="100" fill="none" stroke="${t}" stroke-width="8"/>
  <rect x="0" y="600" width="1024" height="168" fill="url(#lawn)"/>
  <rect x="120" y="600" width="780" height="14" fill="#000" fill-opacity="0.12"/>
  ${room}
</svg>`;
}

// ── Sessions ────────────────────────────────────────────────────────────────
// The finished sessions carry a real configuration (tests/fixtures/sample-
// draft.json, a 3-wall studio saved from the configurator against this server)
// so the quote and the editor price and describe something. MOCK_DRAFT points
// at another one.
const draftPath =
  process.env.MOCK_DRAFT ?? fileURLToPath(new URL("../tests/fixtures/sample-draft.json", import.meta.url));
const sampleDraft = existsSync(draftPath)
  ? JSON.parse(readFileSync(draftPath, "utf8"))
  : null;
const people = [
  ["Hendersons", 186_420, "complete", 16, 12, "won"],
  ["Maria Delgado", 64_980, "complete", 14, 10, null],
  ["The Okafor family", 92_310, "complete", 18, 14, "sent"],
  ["Back porch enclosure", null, "saved_draft", 12, 10, null],
  ["Tom & Jess Whitfield", 48_150, "complete", 12, 10, "lost"],
  ["Ruth Abernathy", 73_600, "generating", 15, 12, null],
  ["Lake house - screen room", 31_240, "saved_draft", 20, 12, null],
  ["Dan Kowalski", 112_900, "complete", 22, 14, "won"],
  ["Priya Raman", 58_420, "failed", 14, 10, null],
  ["Garcia patio cover", 22_380, "complete", 20, 12, null],
];

const sessions = new Map();
people.forEach(([name, price, status, w, d, deal], i) => {
  const id = `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`;
  const isDraft = status === "saved_draft";
  const render = status === "complete" ? `${HOST}/img/render-${i}.svg` : null;
  sessions.set(id, {
    id,
    customer_name: isDraft ? (i === 3 ? "Sam Prescott" : null) : name,
    session_name: isDraft ? name : null,
    total_price: price,
    status,
    width_ft: w,
    depth_ft: d,
    created_at: new Date(now - i * day * 1.7 - i * 3_600_000).toISOString(),
    render_url: render,
    render_urls: render ? [render, `${HOST}/img/render-${i + 20}.svg`] : null,
    house_photo_url: `${HOST}/img/photo-${i}.svg`,
    archived: i === 4,
    deal_status: deal,
    deal_note: deal === "sent" ? "Wants to talk to their HOA first. Call back Thursday." : null,
    salesperson_id: i % 3 === 0 ? "rep-2" : "dev-salesperson-1",
    shared: i === 0 || i === 7,
    checkpoints: null,
    active_checkpoint: null,
    quote_inputs: null,
    notes: "",
    customer_email: isDraft ? null : `${name.split(" ")[0].toLowerCase()}@example.com`,
    draft_state:
      sampleDraft && !isDraft
        ? {
            ...sampleDraft,
            customerName: name,
            _meta: { ...(sampleDraft._meta ?? {}), photoUri: `${HOST}/img/photo-${i}.svg` },
          }
        : { _meta: { photoUri: `${HOST}/img/photo-${i}.svg` } },
  });
});

const reps = {
  "dev-salesperson-1": "frank@example.com",
  "rep-2": "alex.morgan@example.com",
};

// ── Messages: one conversation per rep (backend app/routers/messages.py) ────
// Who is asking comes from the bearer token's payload when there is one (a
// signed-in look at the manager's inbox); with auth off it is the default rep,
// or a manager with MOCK_ADMIN=1.
const NAMES = { "dev-salesperson-1": "Frank", "rep-2": "Alex Morgan", "rep-3": "Jordan Lee", "boss-1": "Pat" };
const ADMINS = new Set(["boss-1"]);
const messages = [];
const addMessage = (rep_id, sender_id, body, minutesAgo, session_id = null, read = false) => {
  const at = new Date(now - minutesAgo * 60_000).toISOString();
  const m = {
    id: `msg-${messages.length + 1}`, created_at: at, rep_id, session_id, sender_id,
    sender_name: NAMES[sender_id] ?? sender_id, to_rep: sender_id !== rep_id, body,
    read_at: read ? at : null,
  };
  messages.push(m);
  return m;
};
{
  const [first, second] = [...sessions.keys()];
  addMessage("rep-2", "rep-2", "Can you look at the Garcia pricing? They want it under 25.", 60 * 50, second, true);
  addMessage("rep-2", "boss-1", "Take the deck off and it lands at 24,100.", 60 * 49, null, true);
  addMessage("rep-2", "rep-2", "Perfect, thank you!", 60 * 48.9, null, true);
  addMessage("dev-salesperson-1", "dev-salesperson-1", "Customer wants a bigger door on Wall B. OK to go to 36?", 6, first);
  addMessage("dev-salesperson-1", "dev-salesperson-1", "They are ready to sign today if so.", 5, first);
}
function caller(req) {
  try {
    const t = String(req.headers.authorization || "").split(" ")[1].split(".")[1];
    const c = JSON.parse(Buffer.from(t, "base64url").toString());
    if (c.sub) return { id: c.sub, admin: c.app_metadata?.role === "admin" };
  } catch {}
  return { id: "dev-salesperson-1", admin: process.env.MOCK_ADMIN === "1" };
}
const labelOf = (id) => (id && sessions.get(id) ? sessions.get(id).customer_name || sessions.get(id).session_name : null);
function inbox(me) {
  const rows = messages.filter((m) => me.admin || m.rep_id === me.id).slice().reverse();
  const by = new Map();
  for (const m of rows) {
    if (!by.has(m.rep_id))
      by.set(m.rep_id, { rep_id: m.rep_id, name: NAMES[m.rep_id] ?? "Rep", last_body: m.body, last_at: m.created_at,
        last_mine: m.sender_id === me.id, last_sender: m.sender_name, unread: 0 });
    const toMe = m.rep_id === me.id ? m.to_rep : me.admin && !m.to_rep;
    if (toMe && !m.read_at && m.sender_id !== me.id) by.get(m.rep_id).unread += 1;
  }
  const out = [...by.values()];
  if (me.admin)
    for (const id of Object.keys(NAMES))
      if (!by.has(id) && !ADMINS.has(id) && id !== me.id)
        out.push({ rep_id: id, name: NAMES[id], last_body: "", last_at: null, last_mine: false, last_sender: "", unread: 0 });
  if (!me.admin) {
    if (!out.length) out.push({ rep_id: me.id, name: "", last_body: "", last_at: null, last_mine: false, last_sender: "", unread: 0 });
    out[0].name = "Your manager";
  }
  return out;
}

// ── HTTP ────────────────────────────────────────────────────────────────────
function send(res, code, body, type = "application/json") {
  res.writeHead(code, {
    "Content-Type": type,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
  });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
  });
}

const list = () =>
  [...sessions.values()].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

export async function handle(req, res) {
    const url = new URL(req.url, "http://mock");
    // The preview mounts this under /api; strip whatever prefix MOCK_BASE has.
    const prefix = new URL(HOST, "http://mock").pathname.replace(/\/+$/, "");
    const path = prefix && url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : url.pathname;
    const p = path.replace(/\/+$/, "") || "/";
    const m = req.method;
    if (m === "OPTIONS") return send(res, 204, "", "text/plain");

    let match;
    if ((match = p.match(/^\/img\/(render|photo)-(\d+)\.svg$/))) {
      const seed = Number(match[2]);
      return send(res, 200, housePhoto(seed, { sunroom: match[1] === "render" }), "image/svg+xml");
    }
    // MOCK_AUTH=1 asks for a sign-in, which is the only way to see the login
    // screen; nothing can actually sign in against this server.
    if (p === "/") return send(res, 200, { status: "ok", auth_required: process.env.MOCK_AUTH === "1" });
    if (p === "/catalog/full") return send(res, 200, catalog);
    if (p === "/catalog/products") return send(res, 200, catalog.product_lines);
    if (p === "/catalog/options") return send(res, 200, catalog.options);
    if (p === "/sessions/mine")
      return send(res, 200, list().filter((s) => s.salesperson_id === "dev-salesperson-1"));
    if (p === "/sessions/all") return send(res, 200, list());
    if (p === "/sessions/reps") return send(res, 200, reps);
    // The Home bar is drawn without sign-in now: its bell and Feedback need an answer.
    if (p === "/messages/unread") return send(res, 200, []);
    if ((p === "/feedback" || p === "/feedback/") && m === "POST") return send(res, 200, { id: "mock-feedback" });
    if (p === "/gallery/index") return send(res, 200, []);
    if (p === "/gallery/urls") return send(res, 200, {});

    if (p === "/sessions/draft/save" && m === "POST") {
      const body = await readBody(req);
      const id = `00000000-0000-4000-9000-${String(sessions.size + 1).padStart(12, "0")}`;
      sessions.set(id, {
        id,
        status: "saved_draft",
        created_at: new Date().toISOString(),
        session_name: body.session_name ?? "Untitled draft",
        customer_name: body.customer_name ?? null,
        total_price: body.total_price ?? null,
        draft_state: body.draft_state ?? {},
        render_url: null,
      });
      return send(res, 200, { id, draft_id: id });
    }
    if ((match = p.match(/^\/sessions\/draft\/save\/(.+)$/))) {
      const { draft_patch, ...body } = await readBody(req);
      const s = sessions.get(match[1]);
      if (!s) return send(res, 404, { detail: "Not found" });
      Object.assign(s, body);
      // Only the changed top-level keys, merged like the real API does.
      if (draft_patch && !body.draft_state) s.draft_state = { ...(s.draft_state ?? {}), ...draft_patch };
      return send(res, 200, { id: match[1], draft_id: match[1] });
    }
    if ((match = p.match(/^\/sessions\/draft\/load\/(.+)$/))) {
      const s = sessions.get(match[1]);
      return s ? send(res, 200, s) : send(res, 404, { detail: "Not found" });
    }
    if ((match = p.match(/^\/sessions\/([^/]+)\/checkpoints/))) {
      return send(res, 200, sessions.get(match[1]) ?? {});
    }
    // The rep's presence, so a watching manager can follow them.
    if ((match = p.match(/^\/sessions\/([^/]+)\/live$/)) && m === "POST") {
      const s = sessions.get(match[1]);
      if (s) s.live = { ...(await readBody(req)), at: new Date().toISOString() };
      return send(res, 200, { ok: true });
    }
    // The manager's mirror. No etag: always the whole row.
    if ((match = p.match(/^\/sessions\/([^/]+)\/watch$/))) {
      const s = sessions.get(match[1]);
      return s ? send(res, 200, { etag: String(Date.now()), row: s }) : send(res, 404, { detail: "Not found" });
    }
    if ((match = p.match(/^\/sessions\/([^/]+)\/override$/)))
      return send(res, 200, { override_at: sessions.get(match[1])?.draft_state?._meta?.overrideAt ?? null });
    if (p === "/messages/people") return send(res, 200, inbox(caller(req)));
    if (p === "/messages/push-token" || p === "/messages/push-token/remove") return send(res, 200, { ok: true });
    if ((match = p.match(/^\/messages\/people\/([^/]+?)(\/read)?$/))) {
      const me = caller(req);
      const rep = decodeURIComponent(match[1]);
      if (!me.admin && rep !== me.id) return send(res, 404, { detail: "Conversation not found" });
      if (m === "POST" && match[2]) {
        const toRep = rep === me.id;
        for (const x of messages)
          if (x.rep_id === rep && x.to_rep === toRep && x.sender_id !== me.id && !x.read_at) x.read_at = new Date().toISOString();
        return send(res, 200, { ok: true });
      }
      if (m === "POST") {
        const body = await readBody(req);
        const x = addMessage(rep, me.id, String(body.body || "").trim(), 0, body.session_id || null);
        return send(res, 200, { ...x, mine: true });
      }
      return send(res, 200, {
        rep_id: rep,
        name: rep === me.id ? "Your manager" : NAMES[rep] ?? "Rep",
        messages: messages.filter((x) => x.rep_id === rep)
          .map((x) => ({ ...x, mine: x.sender_id === me.id, session_label: labelOf(x.session_id) })),
      });
    }
    if ((match = p.match(/^\/messages\/([^/]+?)(\/read)?$/)))
      return send(res, 200, m === "POST" && !match[2]
        ? { id: `mock-${Date.now()}`, body: (await readBody(req)).body, created_at: new Date().toISOString() }
        : m === "POST" ? { ok: true } : []);
    if ((match = p.match(/^\/sessions\/([^/]+)$/))) {
      const s = sessions.get(match[1]);
      if (!s) return send(res, 404, { detail: "Not found" });
      if (m === "PATCH") Object.assign(s, await readBody(req));
      if (m === "DELETE") {
        sessions.delete(match[1]);
        return send(res, 200, { ok: true });
      }
      return send(res, 200, s);
    }
    if (p === "/sessions" && m === "POST") {
      const body = await readBody(req);
      const id = `00000000-0000-4000-a000-${String(sessions.size + 1).padStart(12, "0")}`;
      sessions.set(id, { id, status: "queued", created_at: new Date().toISOString(), ...body });
      return send(res, 200, { id, session_id: id });
    }
    if ((match = p.match(/^\/generate\/status\/(.+)$/))) {
      const s = sessions.get(match[1]);
      return send(res, 200, {
        status: s?.status === "complete" ? "complete" : "generating",
        render_url: s?.render_url ?? null,
        render_urls: s?.render_urls ?? [],
        progress: 0.42,
      });
    }
    if (p.startsWith("/generate")) return send(res, 200, { ok: true });

    send(res, 404, { detail: `mock-api has no ${m} ${p}` });
}

// Run directly: a local server. Imported (the preview function): just `handle`.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  http
    .createServer(handle)
    .listen(PORT, () => console.log(`mock-api listening on ${HOST}`));
}
