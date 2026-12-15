// How `npm run update` reaches builds made from OLDER native code, or on
// another computer (2026-12-15). Pure helpers; publish-update.mjs does the
// file swapping and the publishing, tests/publish_update.test.mjs tests these.
//
// An update only reaches builds whose runtime (a fingerprint of the native
// project) matches. Two things make an installed build's runtime differ from
// this folder's: the native files changed since it was built (the AR module's
// Swift), and the computer it was built on (a Windows checkout hashes CRLF,
// a Mac LF: AGENTS.md "Builds made on the Windows PC hashed CRLF files").
// So for each runtime on the channel: put back the fingerprinted files as
// they were at that build's commit, in LF and then in CRLF, and see which
// gives that runtime. Only then publish to it. The JS published is always
// this folder's.

// The files that differ between builds and that the fingerprint reads.
// Everything else that feeds the fingerprint (package.json, app.json, the
// lockfile) must match the build already, or no swap reaches it and the script
// says so (then `eas fingerprint:compare --build-id <id>` names the file).
export const SWAP_PATHS = [".gitignore", "eas.json", "modules/sightline-ar/ios"];

export const toLF = (s) => s.replace(/\r\n/g, "\n");
export const toCRLF = (s) => toLF(s).replace(/\n/g, "\r\n");

/** The runtimes on a channel, newest build first: runtime -> the newest build with it. */
export function runtimesOf(builds) {
  const out = new Map();
  const sorted = [...builds].sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
  for (const b of sorted) {
    const v = b.runtime?.version ?? b.runtimeVersion;
    if (v && !out.has(v)) out.set(v, { id: b.id, commit: b.gitCommitHash ?? null, createdAt: b.createdAt ?? "" });
  }
  return out;
}

/** `--only a,b` narrows to runtimes starting with those prefixes (8 hex is enough). */
export function pickRuntimes(runtimes, only) {
  if (!only) return [...runtimes.keys()];
  const want = only.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return [...runtimes.keys()].filter((v) => want.some((w) => v.toLowerCase().startsWith(w)));
}

/** The line endings to try a build's files in (a Mac build hashed LF, a Windows one CRLF). */
export const VARIANTS = ["lf", "crlf"];
