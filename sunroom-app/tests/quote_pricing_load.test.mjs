import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const source = readFileSync(new URL('./app/quote.tsx', APP_ROOT), 'utf8');
const section = source.indexOf("// Load the row's own draft_state");
const start = source.indexOf('    let alive = true;', section);
const end = source.indexOf('    // eslint-disable-next-line', start);
assert.ok(start > section && end > start);
const run = new Function('session', 'priceBreakdown', 'configure', 'getFullCatalog', 'setAllOptions', 'setPricingResult', source.slice(start, end));
const tick = () => new Promise(resolve => setImmediate(resolve));
const row = { draft_state: { productLine: 'screen' } };
function load(fetch, session = row, breakdown) {
  const state = {};
  const cleanup = run(session, breakdown, { hydrateFromDraft: draft => { state.draft = draft; } }, fetch,
    options => { state.options = options; }, result => { state.result = result; });
  return { state, cleanup };
}
const failed = load(async () => { throw new Error('offline'); });
await tick();
assert.deepEqual(failed.state.result, { session: row, error: true });
const options = [{ id: 'option' }];
const retry = load(async () => ({ options }));
await tick();
assert.equal(retry.state.options, options);
assert.equal(retry.state.draft, row.draft_state);
assert.deepEqual(retry.state.result, { session: row, error: false });
const empty = load(async () => ({ options: [] }));
await tick();
assert.equal(empty.state.result.error, true);
let resolve;
const stale = load(() => new Promise(done => { resolve = done; }));
stale.cleanup();
resolve({ options });
await tick();
assert.equal(stale.state.result, null);
assert.deepEqual(stale.state.options, []);
const unexpected = () => assert.fail('Catalog should not be requested');
// A price handed over by the flow still loads the DESIGN (the contract reads
// it: page 5's drawing came out blank, 2026-12-16), but never the pricing result.
const handed = load(async () => ({ options }), row, '[{"name":"Existing line"}]');
await tick();
assert.equal(handed.state.draft, row.draft_state, 'the design is loaded even with a price handed over');
assert.equal(handed.state.options, options);
assert.equal(handed.state.result, null, 'a handed-over price is not marked rebuilt');
load(unexpected, {});
console.log('Quote pricing load: failure, retry, empty catalog, stale response, handed-over price still loads the design, legacy quote passed.');
