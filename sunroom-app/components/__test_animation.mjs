/**
 * Guard for the animated-node bug that froze the generate screen's spinner.
 *
 *   node sunroom-app/components/__test_animation.mjs
 *
 * `value.interpolate({...})` builds a NEW animated node every time it runs. Put
 * that call in a render body and each re-render swaps in a fresh node, while an
 * already-running animation keeps driving the old one. With `useNativeDriver`
 * the animation then appears to freeze — which is exactly what happened: the
 * ring stopped the moment the job status changed to "queued" and never
 * restarted, because the four in-flight statuses each re-rendered the mark.
 *
 * The rule: every `.interpolate(` must be memoized (useMemo) or held in a ref,
 * so the node survives re-renders. Nothing here needs a test framework.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx") || p.endsWith(".ts")) out.push(p);
  }
  return out;
}

const offenders = [];
const loopsWithoutStop = [];

for (const file of walk(root)) {
  const src = readFileSync(file, "utf8");
  const lines = src.split("\n");

  lines.forEach((line, i) => {
    if (!line.includes(".interpolate(")) return;
    // Look back a few lines: a memoized/ref'd interpolation is introduced by
    // useMemo(... or useRef(..., and reads as an assignment, not JSX.
    const window = lines.slice(Math.max(0, i - 3), i + 1).join("\n");
    const memoized = /useMemo\(|useRef\(/.test(window);
    if (!memoized) {
      offenders.push(`${relative(root, file)}:${i + 1}  ${line.trim()}`);
    }
  });

  // Every Animated.loop must be stopped on unmount, or it keeps running against
  // an unmounted tree (the generate screen mounts and unmounts per job).
  if (src.includes("Animated.loop(") && !src.includes(".stop()")) {
    loopsWithoutStop.push(relative(root, file));
  }
}

let failed = false;

if (offenders.length) {
  failed = true;
  console.error("FAIL: interpolate() not memoized (rebuilt on every render):");
  for (const o of offenders) console.error("   " + o);
} else {
  console.log("interpolations: all memoized, animated nodes survive re-renders");
}

if (loopsWithoutStop.length) {
  failed = true;
  console.error("FAIL: Animated.loop with no .stop() cleanup:");
  for (const f of loopsWithoutStop) console.error("   " + f);
} else {
  console.log("animated loops: all have stop() cleanup");
}

process.exit(failed ? 1 : 0);
