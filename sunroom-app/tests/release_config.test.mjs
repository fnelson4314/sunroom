// Exercise the real pre-install hook and the OTA gate without network access.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "sunroom-config-"));
const out = join(cwd, "services/config.ts");
const example = readFileSync(join(root, "services/config.example.ts"), "utf8");
const env = { SUPABASE_URL: "https://example.invalid", SUPABASE_ANON_KEY: "fixture-anon", API_KEY: 'test"$&' };
const run = (script, values = {}) => spawnSync(process.execPath, [join(root, "scripts", script)], {
  cwd, encoding: "utf8", env: { PATH: cwd, ...values },
});
const hook = (values) => run("eas-config.js", values);
try {
  mkdirSync(join(cwd, "services"));
  writeFileSync(join(cwd, "eas.json"), readFileSync(join(root, "eas.json")));
  const template = join(cwd, "services/config.example.ts");
  writeFileSync(template, example.replace(/= ".*";/g, '= "";'));
  for (const bad of [{ SUPABASE_URL: "bad" }, { SUPABASE_ANON_KEY: " " }, { API_KEY: "" }]) {
    assert.equal(hook({ ...env, ...bad }).status, 1);
  }
  assert.equal(hook(env).status, 0);
  const generated = readFileSync(out, "utf8");
  const exports = {};
  const js = ts.transpile(generated, { module: ts.ModuleKind.CommonJS });
  new Function("exports", js)(exports);
  for (const key of Object.keys(env)) assert.equal(exports[key], env[key]);
  assert.equal(exports.CAPTURE_CORNER_TOP_POINT, false);
  const auth = { persistSession: false, autoRefreshToken: false };
  assert.throws(() => createClient("", env.SUPABASE_ANON_KEY, { auth }), /supabaseUrl/i);
  assert.throws(() => createClient(env.SUPABASE_URL, "", { auth }), /supabaseKey/i);
  createClient(exports.SUPABASE_URL, exports.SUPABASE_ANON_KEY, { auth });
  assert.equal(hook({}).status, 0);
  assert.equal(readFileSync(out, "utf8"), generated);
  for (const bad of [example, generated.replace(env.SUPABASE_URL, "https://ci.invalid"),
    generated.replace(env.SUPABASE_ANON_KEY, ""), generated.replace(env.SUPABASE_URL, "invalid"),
    generated + '\nexport const API_KEY = "duplicate";']) {
    writeFileSync(out, bad);
    assert.equal(hook(env).status, 1);
    const ota = run("publish-update.mjs");
    assert.equal(ota.status, 1);
    assert.match(ota.stderr, /services\/config\.ts:/);
    assert.equal(readFileSync(out, "utf8"), bad);
  }
  console.log("Release config passes Supabase startup and rejects invalid builds and updates");
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
