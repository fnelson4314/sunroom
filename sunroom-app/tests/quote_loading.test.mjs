import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const source = readFileSync(new URL('./app/quote.tsx', APP_ROOT), 'utf8');
const start = source.indexOf('    let alive = true;');
const end = source.indexOf('  }, [sessionId, loadAttempt]);', start);
assert.ok(start > 0 && end > start);
const names = ['setLoading', 'setLoadError', 'setSession', 'setShareToken', 'setInputSaveStatus',
  'setBeforeErr', 'setAfterErr', 'setFdPctStr', 'setYesPctStr', 'setDepositStr', 'enterSavedSession'];
const run = new Function('sessionId', 'getSession', 'lastSavedInputs', 'console', ...names, source.slice(start, end));
const tick = () => new Promise(resolve => setImmediate(resolve));
function load(id, fetch) {
  const state = {};
  const saved = { current: 'previous inputs' };
  const cleanup = run(id, fetch, saved, { warn() {} }, ...names.map(name => value => { state[name] = value; }));
  return { state, saved, cleanup };
}

const failed = load('saved', async () => { throw new Error('offline'); });
await tick();
assert.equal(failed.state.setLoadError, true);
assert.equal(failed.state.setLoading, false);
assert.equal(failed.state.setSession, null);
assert.equal(failed.saved.current, null);

const row = { id: 'saved', quote_inputs: { fd_pct: '15', yes_pct: '5', deposit: '1000' }, share_token: 'token' };
const retry = load('saved', async () => row);
await tick();
assert.equal(retry.state.setLoadError, false);
assert.equal(retry.state.setSession, row);
assert.equal(retry.state.enterSavedSession, row);
assert.equal(retry.state.setFdPctStr, '15');
assert.deepEqual(JSON.parse(retry.saved.current), row.quote_inputs);

let resolveOld;
const stale = load('old', () => new Promise(resolve => { resolveOld = resolve; }));
stale.cleanup();
resolveOld(row);
await tick();
assert.equal(stale.state.setSession, null);
assert.equal(stale.state.enterSavedSession, undefined);
assert.equal(stale.saved.current, null);

const local = load(undefined, () => { assert.fail('Local quote must not fetch a session'); });
await tick();
assert.equal(local.state.setLoading, false);
assert.equal(local.state.setLoadError, false);
const missing = load('missing', async () => null);
await tick();
assert.equal(missing.state.setLoadError, true);
console.log('Quote loading: failure, retry, stale response, local quote, missing row passed.');
