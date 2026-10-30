// A generate job that never leaves "queued" is LOST, not slow (2026-09-29,
// session 5bb85c0e: a Redis blip dropped it in transit and the rep watched
// "queued" for 7 minutes, then Cancel 500'd). The generate screen re-sends it
// ONCE and gives up honestly later. The worker's queued->generating claim is
// what makes the re-send safe; sunroom-backend/tests/test_job_claim.py pins it.
//
// Structural: driving it for real needs a timer, the API and a stuck job.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const src = readFileSync(new URL("./app/generate.tsx", APP_ROOT), "utf8");
const num = (name) => {
  const m = new RegExp(`const ${name} = ([\\d_]+);`).exec(src);
  assert.ok(m, `${name} must exist`);
  return Number(m[1].replace(/_/g, ""));
};
const resend = num("QUEUE_RESEND_MS");
const giveUp = num("QUEUE_GIVE_UP_MS");

// The worker picks a job up in about a second; but a job can legitimately wait
// behind another one, and every re-send is a second message on the queue.
assert.ok(resend >= 30_000, "re-send too eagerly and every busy minute doubles the queue");
assert.ok(giveUp > resend * 2, "give the re-sent copy time to be picked up before giving up");

// The re-send is the SAME payload, sent once.
assert.match(src, /payloadRef\.current = payload;/, "the first send must record its payload");
assert.match(src, /await startGeneration\(payload\);/, "the first send must use that same payload");
assert.match(
  src,
  /if \(!resent && waited >= QUEUE_RESEND_MS\) \{\s*resent = true;\s*[\s\S]{0,80}startGeneration\(payloadRef\.current\)/,
  "re-send exactly once, latching before the call",
);
// ...and the give-up ends the poll and says why, rather than spinning forever.
const giveUpBlock = src.slice(src.indexOf("waited >= QUEUE_GIVE_UP_MS"));
// The give-up releases the row (cancel rolls back the price), QA 2026-10-29.
assert.match(giveUpBlock.slice(0, 600), /clearInterval\(pollRef\.current!\);[\s\S]{0,250}cancelGeneration\(id\)[\s\S]{0,80}setStatus\("failed"\);/);

console.log("lost job: re-sent once after", resend / 1000, "s, given up after", giveUp / 1000, "s");
