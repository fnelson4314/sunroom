import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

// Exercise the actual Home handler without making network or storage calls.
const source = readFileSync(new URL("./app/(tabs)/index.tsx", APP_ROOT), "utf8");
const handler = source.match(/  const handleSync = async \(\) => \{[\s\S]*?\n  \};/)[0];
let pending, renders, message, syncing, calls = 0, refreshes = 0;
let release;
let flush = () => new Promise((resolve) => { release = resolve; });
const ref = {current:false};
const run = new Function("syncRef", "setSyncing", "setSyncMessage", "flushQueue", "setPending", "pendingGenerations", "setPendingRenders", "fetchSessions", handler + "; return handleSync;")(
  ref, value => {syncing=value;}, value => {message=value;}, () => {calls++;return flush();},
  value => {pending=value;}, async()=>1, value=>{renders=value;}, async(sync)=>{assert.equal(sync,false);refreshes++;},
);
const first = run();
await run();
assert.equal(calls,1,"repeated presses must not overlap");
assert.equal(syncing,true);
release(2);
await first;
assert.equal(pending,2);
assert.equal(renders,1);
assert.ok(message.includes("still waiting"));
assert.equal(syncing,false);
assert.equal(refreshes,1);
flush=async()=>0;
await run();
assert.equal(pending,0);
assert.ok(message.includes("No items remain"));
flush=async()=>{throw new Error("storage failure");};
await run();
assert.ok(message.includes("Please retry"));
assert.equal(ref.current,false);
assert.equal(syncing,false);
console.log("Manual sync: overlap guard, remaining count, refresh, empty queue and error recovery pass.");
