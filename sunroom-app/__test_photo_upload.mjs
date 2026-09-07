// photoUri is the FIRST field of the render key, so re-uploading an already
// stored house photo under a new name invalidated the render_key of every
// checkpoint on the row: a reopened design compared as CHANGED for ever and
// Regenerate offered "this replaces your current design render" after the rep
// had changed nothing. It also left one duplicate of the same photo in the
// bucket per generation.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("./services/api.ts", import.meta.url), "utf8");
const prefix = source.match(/const STORED_PHOTO_PREFIX = [^;]+;/)[0];
const fn = source.match(/export const uploadHousePhoto = async \([\s\S]*?\n\};/)[0];

const SUPABASE_URL = "https://example.supabase.co";
const SUPABASE_ANON_KEY = "anon";
const uploaded = [];
const fetchStub = async (url, init) => {
  if (!init) return { blob: async () => "blob" };
  uploaded.push(url);
  return { ok: true, text: async () => "" };
};

const exports = {};
new Function("exports", "SUPABASE_URL", "SUPABASE_ANON_KEY", "fetch", ts.transpileModule(
  `${prefix}\n${fn}`,
  { compilerOptions: { module: ts.ModuleKind.CommonJS } },
).outputText)(exports, SUPABASE_URL, SUPABASE_ANON_KEY, fetchStub);
const { uploadHousePhoto } = exports;

// A photo already in the bucket comes back untouched and uploads NOTHING —
// the URL must be byte-identical or the render key moves.
const stored = `${SUPABASE_URL}/storage/v1/object/public/renders/house-photos/temp-1788643896084.jpg`;
assert.equal(await uploadHousePhoto(stored, `temp-${Date.now()}`), stored);
assert.deepEqual(uploaded, []);

// Reopening twice in a row must not drift, however the caller names the upload.
assert.equal(await uploadHousePhoto(stored, "preview-1"), stored);
assert.equal(await uploadHousePhoto(stored, "preview-2"), stored);
assert.deepEqual(uploaded, []);

// A freshly captured or re-plotted photo is local, so it still uploads.
const fresh = await uploadHousePhoto("file:///tmp/house.jpg", "draft-abc");
assert.equal(fresh, `${SUPABASE_URL}/storage/v1/object/public/renders/house-photos/draft-abc.jpg`);
assert.equal(uploaded.length, 1);

// A look-alike host is not our bucket and must not be trusted as one.
await uploadHousePhoto("https://evil.example.com/storage/v1/object/public/renders/x.jpg", "draft-x");
assert.equal(uploaded.length, 2);

// ── upload names must not be guessable ──────────────────────────────────────
// The renders bucket is PUBLIC and not anonymously listable, so the object name
// is the only thing protecting it. Renders are <uuid>.jpg; house photos were
// `temp-<epoch ms>`, a bare 13-digit clock reading, and a photo of a customer's
// house is the one thing in that bucket worth guessing at.
const nameFn = source.match(/export const photoUploadName = [^;]+;/)[0];
const nameExports = {};
new Function("exports", ts.transpileModule(
  nameFn.replace("export const", "const") +
    "\nexports.photoUploadName = photoUploadName;",
  { compilerOptions: { module: ts.ModuleKind.CommonJS } },
).outputText)(nameExports);
const { photoUploadName } = nameExports;

const a = photoUploadName("temp");
assert.match(a, /^temp-\d+-[a-z0-9]{6,}$/, `unexpected shape: ${a}`);
// Two names minted in the same millisecond must still differ — a timestamp
// alone is exactly what made these enumerable.
const many = new Set(Array.from({ length: 500 }, () => photoUploadName("temp")));
assert.equal(many.size, 500, "upload names collided");
// The random part carries real entropy, not a constant tail.
const tails = new Set([...many].map((n) => n.split("-").pop()));
assert.ok(tails.size > 490, `random suffix is not random: ${tails.size} distinct`);
assert.ok(photoUploadName("preview").startsWith("preview-"));

console.log("house photo: an already-stored photo is reused, not re-uploaded, and upload names are unguessable");
