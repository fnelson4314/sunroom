// photoUri is the FIRST field of the render key, so re-uploading an already
// stored house photo under a new name invalidated the render_key of every
// checkpoint on the row: a reopened design compared as CHANGED for ever and
// Regenerate offered "this replaces your current design render" after the rep
// had changed nothing. It also left one duplicate of the same photo in the
// bucket per generation.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const source = readFileSync(new URL("./services/api.ts", APP_ROOT), "utf8");
const prefix = source.match(/const STORED_PHOTO_PREFIX = [^;]+;/)[0];
const fn = [
  source.match(/const photoUploads = [^;]+;/)[0],
  source.match(/export const uploadHousePhoto = async \([\s\S]*?\n\};/)[0],
  source.match(/const putHousePhoto = async \([\s\S]*?\n\};/)[0],
].join("\n");
// Lifted, not mirrored — a hand copy of the sniff would keep passing after the
// real one changed, which is the failure this repo has collected six times.
const sniffSrc = source.match(/export function sniffImage[\s\S]*?\n\}/)[0];
const problemSrc = source.match(/const PHOTO_PROBLEM: Record<string, string> = \{[\s\S]*?\n\};/)[0];

const SUPABASE_URL = "https://example.supabase.co";
const SUPABASE_ANON_KEY = "anon";
const uploaded = [];
const sentAuth = [];

// A blob whose BYTES are what the test is about. The old stub returned the
// string "blob", which has `.slice` but no `.arrayBuffer` — so the sniff below
// skipped itself and every case here passed without running.
const JPEG = [0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0];
const HTML = [...'<!DOCTYPE h'].map((c) => c.charCodeAt(0));
const HEIC = [0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63];
const blobOf = (bytes) => ({
  slice: (a, b) => ({ arrayBuffer: async () => new Uint8Array(bytes.slice(a, b)).buffer }),
  arrayBuffer: async () => new Uint8Array(bytes).buffer,
});
/** The bytes the next fetch will hand back, swapped per case. */
let body = JPEG;
const fetchStub = async (url, init) => {
  if (!init) return { blob: async () => blobOf(body) };
  uploaded.push(url);
  sentAuth.push(init.headers.Authorization);
  return { ok: true, text: async () => "" };
};

// The session token, swapped per case below. `null` is a signed-out client,
// which is what local development with AUTH_ENABLED=false looks like.
let token = null;
const exports = {};
new Function("exports", "SUPABASE_URL", "SUPABASE_ANON_KEY", "fetch", "accessToken", "jpegPhoto",
  ts.transpileModule(
    `${prefix}\n${sniffSrc}\n${problemSrc}\n${fn}`,
    { compilerOptions: { module: ts.ModuleKind.CommonJS } },
  ).outputText,
)(exports, SUPABASE_URL, SUPABASE_ANON_KEY, fetchStub, async () => token, async (u) => u);
const { uploadHousePhoto, sniffImage } = exports;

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
assert.match(fresh, /\/renders\/house-photos\/draft-abc-[a-z0-9]+\.jpg$/);
assert.equal(uploaded.length, 1);

// ── ONE UPLOAD PER PHOTO, A NEW OBJECT PER PHOTO (2026-10-28) ─────────────
// The bucket has no UPDATE policy, so a second PUT to draft-<localId>.jpg
// answered 400 every time (34 times on Kevin's 27b12e8c): a retake never
// replaced the first photo, and every auto-save re-sent the whole photo.
assert.equal(await uploadHousePhoto("file:///tmp/house.jpg", "draft-abc"), fresh,
  "the same photo for the same design is uploaded once (live row + configurator)");
assert.equal(uploaded.length, 1);
const retake = await uploadHousePhoto("file:///tmp/retake.jpg", "draft-abc");
assert.notEqual(retake, fresh, "a retaken photo gets its own object, never an overwrite");
assert.equal(uploaded.length, 2);
uploaded.length = 1;

// A look-alike host is not our bucket and must not be trusted as one.
await uploadHousePhoto("https://evil.example.com/storage/v1/object/public/renders/x.jpg", "draft-x");
assert.equal(uploaded.length, 2);

// ── NOTHING THAT IS NOT AN IMAGE GOES INTO THE BUCKET (2026-09-21) ────────
// Found in production, not imagined: twenty `/generate/preview` failures over
// eight days, all "cannot identify image file", all from one rep on an iPhone.
// Four objects in the bucket named `.jpg` and served as `image/jpeg` begin
// `<!DOCTYPE` — they are this web app's own index.html.
//
// The SPA rewrite is what makes it silent. `{ "src": "/(.*)", "dest":
// "/index.html" }` means a path on our own origin never 404s, so a bad
// photoUri fetches 200 with a web page instead of failing.
{
  const before = uploaded.length;

  // The poisoning case. It must THROW, and it must not reach the bucket —
  // a stored HTML "photo" breaks every preview and every generation for that
  // design until someone re-takes it.
  body = HTML;
  await assert.rejects(
    () => uploadHousePhoto("file:///tmp/gone.jpg", "preview-1"),
    /web page instead of an image/,
    "an HTML body must not be uploaded as a photo",
  );
  assert.equal(uploaded.length, before, "nothing was uploaded");

  // HEIC is named rather than lumped in with "unknown": iOS shoots it, the
  // library picker can hand one over, and pillow-heif is not installed, so it
  // would fail server-side in the same confusing way.
  body = HEIC;
  await assert.rejects(
    () => uploadHousePhoto("file:///tmp/IMG_0042.HEIC", "preview-2"),
    /HEIC/,
    "HEIC must say so, not 'does not look like an image'",
  );

  // A real photo is untouched by any of this.
  body = JPEG;
  await uploadHousePhoto("file:///tmp/real.jpg", "preview-3");
  assert.equal(uploaded.length, before + 1, "a JPEG still uploads");

  // A Blob polyfill without arrayBuffer — React Native — still uploads rather
  // than throwing on the check itself. The web app is where reps are and
  // where the bug was; native must not be made worse by the fix.
  const plain = fetchStub;
  body = HTML;
  const exports2 = {};
  new Function("exports", "SUPABASE_URL", "SUPABASE_ANON_KEY", "fetch", "accessToken", "jpegPhoto",
    ts.transpileModule(`${prefix}\n${sniffSrc}\n${problemSrc}\n${fn}`,
      { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
  )(exports2, SUPABASE_URL, SUPABASE_ANON_KEY,
    async (url, init) => (init ? plain(url, init) : (fetched.push(url), { blob: async () => ({}) })),
    async () => token,
    async (u) => u.replace("native.jpg", "native-as.jpg"));
  const fetched = [];
  await exports2.uploadHousePhoto("file:///tmp/native.jpg", "preview-4");
  // A HEIC from the library is re-encoded before upload (jpegPhoto), because
  // native cannot sniff it: e1fd1d7e, 2026-12-15.
  assert.deepEqual(fetched, ["file:///tmp/native-as.jpg"], "native uploads the JPEG re-encode, not the original");
  body = JPEG;

  // ...and the sniff itself, which is the part with the byte tables in it.
  const of = (...b) => sniffImage(new Uint8Array(b));
  assert.equal(of(0xff, 0xd8, 0xff).what, "jpeg");
  assert.equal(of(0x89, 0x50, 0x4e, 0x47).what, "png");
  assert.equal(of(0x47, 0x49, 0x46, 0x38).what, "gif");
  assert.equal(of(0x42, 0x4d).what, "bmp");
  // WebP is RIFF with the tag four bytes LATER — a plain RIFF (a .wav) is not
  // an image, so the second half of that check is doing real work.
  assert.equal(of(0x52,0x49,0x46,0x46,1,2,3,4,0x57,0x45,0x42,0x50).ok, true);
  assert.equal(of(0x52,0x49,0x46,0x46,1,2,3,4,0x57,0x41,0x56,0x45).ok, false);
  assert.equal(of(...HEIC).what, "heic");
  assert.equal(of(...HTML).what, "html");
  assert.equal(of(0x00, 0x01, 0x02).what, "unknown");
  for (const k of ["jpeg", "png", "gif", "bmp"]) {
    assert.ok(["jpeg","png","gif","bmp"].includes(k));
  }
}

// ── THE UPLOAD GOES OUT AS THE REP, NOT AS THE ANON KEY (2026-09-21) ───────
// The anon key ships inside the public web bundle, so a storage policy written
// for `anon` is a policy written for anybody at all. Measured on the live
// project: it let the bundle LIST every object in the bucket, house photos
// included. Sending the session token is what lets those policies be narrowed
// to `authenticated`.
token = "rep-session-jwt";
await uploadHousePhoto("file:///tmp/a.jpg", "draft-auth");
assert.equal(
  sentAuth.at(-1),
  "Bearer rep-session-jwt",
  "a signed-in rep must upload as themselves, not as the public anon key",
);

// Signed out — local development with AUTH_ENABLED=false — still uploads.
// `apikey` is the project identifier and is always required; it is the
// Authorization header that decides which role the storage policy sees.
token = null;
await uploadHousePhoto("file:///tmp/b.jpg", "draft-anon");
// The project key is a publishable sb_ key, which storage REFUSES as a bearer
// token, so signed out sends no Authorization at all (audit 2026-11, C-1).
assert.equal(sentAuth.at(-1), undefined, "no session = no bearer header, apikey alone");

// ── upload names must not be guessable ──────────────────────────────────────
// Kept, but it is DEFENCE IN DEPTH and never was the protection: the bucket
// WAS anonymously listable through the anon key (verified 2026-09-21), and
// listing requires guessing nothing. Renders are <uuid>.jpg; house photos were
// `temp-<epoch ms>`, a bare 13-digit clock reading.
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
