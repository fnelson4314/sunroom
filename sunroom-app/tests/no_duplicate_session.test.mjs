/**
 * ONE DESIGN = ONE ROW.
 *
 * A rep at an appointment (2026-09-17) came away with two identical sessions a
 * second apart. Every screen that can INSERT a configurations row does it from
 * an async handler that leaves its button live for the whole round trip, so a
 * second tap on a slow connection is a second row — and the two callers that
 * read `draftId` out of a param or out of state both read it BEFORE the first
 * call had an id to report.
 *
 * Structural, like tests/test_visible_walls.js on server.js: these are guards,
 * not logic, and the way they break is by being deleted during a tidy-up. Each
 * assertion names the row it stops being inserted.
 */
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");
let failures = 0;
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures++;
};

const configure = read("./app/configure.tsx");
const preview = read("./app/preview.tsx");
const generate = read("./app/generate.tsx");

// configure.tsx — Generate calls autoSaveDraft({create:true}), which POSTs a
// new draft row whenever `draftId` state is still null. Two concurrent calls
// both see null.
check(
  "configure: handleGenerate refuses to re-enter while one is in flight",
  /const handleGenerate = async \([^)]*\) => \{\s*if \(generatingRef\.current\) return;\s*generatingRef\.current = true;/.test(
    configure,
  ),
);
check(
  "configure: the Generate button is disabled while that call is in flight",
  /onPress=\{\(\) => handleGenerate\("generate"\)\}\s*loading=\{isGenerating\}/.test(
    configure,
  ),
);
// Both FREE looks (the photo composite and the 3D view) go through the same
// handler and hang off the same row, so every button that reaches one has to
// go quiet with it. Counted rather than pinned at a number: a fourth entry
// added later is covered without anyone remembering to come back here.
const freeCalls = configure.match(/handleGenerate\("(?:preview|scene)"\)/g) ?? [];
const freeGuarded =
  configure.match(/handleGenerate\("(?:preview|scene)"\)\}\s*disabled=\{[^}]*isGenerating/g) ?? [];
check(
  "configure: every free-look button is disabled too (same handler, same row)",
  freeCalls.length > 0 && freeCalls.length === freeGuarded.length,
);

// preview.tsx — each router.push MOUNTS a generate screen, and that screen
// inserts the row. Two pushes are two rows.
check(
  "preview: the push to /generate happens at most once per visit",
  /if \(pushedRef\.current\) return;\s*pushedRef\.current = true;\s*router\.push\(/.test(
    preview,
  ),
);
check(
  "preview: and re-arms on focus, so Cancel does not leave a dead button",
  /useFocusEffect\(\s*useCallback\(\(\) => \{\s*pushedRef\.current = false;/.test(
    preview,
  ),
);

// generate.tsx — the insert itself. Three ways in: the mount effect (twice
// under StrictMode), Retry after a failure past the insert, and the offline
// flusher replaying an entry that never learned the row's id.
check(
  "generate: the pipeline starts exactly once per mount",
  /if \(startedRef\.current\) return;\s*startedRef\.current = true;\s*startPipeline\(\);/.test(
    generate,
  ),
);
check(
  "generate: Retry reuses the row this screen already created",
  /const existingRow = rowIdRef\.current;\s*if \(existingRow\) \{/.test(generate) &&
    !/if \(params\.draftId\) \{\s*await updateSession/.test(generate),
);
check(
  "generate: a parked generation carries the created row's id, not the param",
  /queueGeneration\(\{\s*draftId: rowIdRef\.current,/.test(generate),
);

console.log(failures === 0 ? "\nAll passed" : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
