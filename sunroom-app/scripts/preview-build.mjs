#!/usr/bin/env node
/**
 * Builds the DESIGN PREVIEW: the web app plus a stand-in backend, as one
 * Vercel deployment (Build Output API v3, `.vercel/output/`).
 *
 *   npm run preview:build
 *
 * What it is for: looking at the app, on any device, with a dozen sample
 * designs in it, without a workstation running four processes. What it is not:
 * a way to reach real data. The bundle points at `/api` on its own origin, and
 * `/api` is scripts/mock-api.mjs running as a single function, so nothing in a
 * preview can read or write a customer's session. That is also why it needs no
 * change to the real API's CORS list.
 *
 * Prices are the test fixture's placeholders, not the live catalog.
 *
 * Production is untouched: it is still `npm run export:web` into dist-web and a
 * hand deploy (web-host/README.md). This writes only `dist-preview/` and
 * `.vercel/output/`, both gitignored.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const at = (...p) => path.join(root, ...p);

// services/config.ts is gitignored (real keys live there on the workstation).
// A preview never talks to Supabase: the mock answers auth_required=false, so
// the values only have to LOOK like a url and a key, the same as CI's.
if (!existsSync(at("services/config.ts"))) {
  writeFileSync(
    at("services/config.ts"),
    [
      'export const SUPABASE_URL = "https://preview.invalid";',
      'export const SUPABASE_ANON_KEY = "preview-anon-key";',
      'export const API_KEY = "preview";',
      "export const CAPTURE_CORNER_TOP_POINT = false;",
      "",
    ].join("\n"),
  );
  console.log("wrote placeholder services/config.ts");
}

// --clear (below) is load-bearing: EXPO_PUBLIC_API_URL is inlined at build
// time and Metro caches the bundle, so a preview built right after a
// production export came out pointed at the REAL api (2026-10-15).
const out = at("dist-preview");
rmSync(out, { recursive: true, force: true });
const exp = spawnSync(
  process.execPath,
  [at("node_modules/expo/bin/cli"), "export", "-p", "web", "--output-dir", "dist-preview", "--clear"],
  {
    cwd: root,
    stdio: "inherit",
    // CAPTURE_ASSIST: the live room outline on the camera screen, as in production.
    // FIT_ROOM: Fit the Room (utils/fitRoom.ts), on the test site only until
    // it is tried in the field. The production export does not set it.
    env: {
      ...process.env,
      EXPO_PUBLIC_API_URL: "/api",
      EXPO_PUBLIC_CAPTURE_ASSIST: "1",
      EXPO_PUBLIC_FIT_ROOM: "1",
      CI: "1",
    },
  },
);
if (exp.status !== 0) process.exit(exp.status ?? 1);

// Same mirror export:web does: some hosts drop directories called
// node_modules, and the fonts and icon assets live under one.
if (existsSync(path.join(out, "assets/node_modules")))
  cpSync(path.join(out, "assets/node_modules"), path.join(out, "assets/vendor"), { recursive: true });

const vo = at(".vercel/output");
rmSync(vo, { recursive: true, force: true });
mkdirSync(vo, { recursive: true });
cpSync(out, path.join(vo, "static"), { recursive: true });

// The function: the mock, its catalog and its sample design, and an entry that
// points the mock at its own path before loading it.
const fn = path.join(vo, "functions/api.func");
mkdirSync(fn, { recursive: true });
cpSync(at("scripts/mock-api.mjs"), path.join(fn, "mock-api.mjs"));
cpSync(at("tests/fixtures/catalog.json"), path.join(fn, "catalog.json"));
cpSync(at("tests/fixtures/sample-draft.json"), path.join(fn, "sample-draft.json"));
writeFileSync(
  path.join(fn, "index.mjs"),
  `import { fileURLToPath } from "node:url";
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
process.env.MOCK_BASE = "/api";
process.env.MOCK_CATALOG = here("./catalog.json");
process.env.MOCK_DRAFT = here("./sample-draft.json");
const { handle } = await import("./mock-api.mjs");
export default function handler(req, res) {
  return handle(req, res);
}
`,
);
writeFileSync(
  path.join(fn, ".vc-config.json"),
  JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs" }, null, 2),
);
writeFileSync(path.join(fn, "package.json"), JSON.stringify({ type: "module" }));

// Routes: the API, then files, then the same SPA rules as web-host/vercel.json.
writeFileSync(
  path.join(vo, "config.json"),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: "/api(/.*)?", dest: "/api" },
        { src: "/assets/node_modules/(.*)", dest: "/assets/vendor/$1" },
        { handle: "filesystem" },
        { src: "/session/[^/]+/?", dest: "/index.html" },
        { src: "/([^/.]+)/?", dest: "/$1.html" },
        { src: "/(.*)", dest: "/index.html" },
      ],
    },
    null,
    2,
  ),
);
console.log("preview ready in .vercel/output");
