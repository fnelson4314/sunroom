import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);
const source = readFileSync(new URL('./app/quote.tsx', APP_ROOT), 'utf8');
const start = source.indexOf('    if (!sessionId || lastSavedInputs.current === null) return;');
const end = source.indexOf('  }, [sessionId, fdPctStr', start);
assert.ok(start > 0 && end > start);
const run = new Function('sessionId', 'lastSavedInputs', 'fdPctStr', 'yesPctStr', 'depositStr', 'setInputSaveStatus', 'setTimeout', 'clearTimeout', 'updateSession', 'console', 'inputSavePending', source.slice(start, end));
const tick = () => new Promise(resolve => setImmediate(resolve));
let status, timer, fail = true, writes = 0;
const saved = { current: '{}' };
const inputSavePending = { current: null };
const invoke = () => run('session', saved, '10', '5', '500', value => { status = value; },
  fn => { timer = fn; return 1; }, () => {}, async (_id, payload) => {
    writes++;
    assert.equal(payload.quote_inputs.deposit, '500');
    if (fail) throw new Error('offline');
  }, { warn() {} }, inputSavePending);
invoke();
assert.equal(status, 'saving');
assert.equal(writes, 0);
timer(); await tick();
assert.equal(status, 'error');
assert.equal(saved.current, '{}');
fail = false;
invoke(); timer(); await tick();
assert.equal(status, 'saved');
assert.equal(JSON.parse(saved.current).fd_pct, '10');
invoke();
assert.equal(writes, 2, 'Unchanged inputs must not write');
saved.current = '{}';
const cleanup = invoke();
timer(); cleanup(); await tick();
assert.equal(saved.current, '{}', 'Old completion must not update a new session');
console.log('Quote input save: debounce, failure, retry, unchanged values and stale completion passed.');

const original = JSON.stringify({ fd_pct: '0', yes_pct: '5', deposit: '500' });
saved.current = original;
const requests = [];
const releases = [];
const change = value => run('session', saved, value, '5', '500', next => { status = next; },
  fn => { timer = fn; return 1; }, () => {}, async (_id, payload) => {
    requests.push(payload.quote_inputs.fd_pct);
    await new Promise(resolve => releases.push(resolve));
  }, { warn() {} }, inputSavePending);
const cancelFirst = change('10'); timer(); await tick();
cancelFirst();
const cancelSecond = change('20'); timer(); await tick();
assert.deepEqual(requests, ['10'], 'Later writes must wait');
cancelSecond();
change('0'); timer(); await tick();
releases.shift()(); await tick();
assert.deepEqual(requests, ['10', '0'], 'Skip superseded queued value and restore original after in-flight write');
releases.shift()(); await tick();
assert.equal(saved.current, original);
assert.equal(status, 'saved');
assert.equal(inputSavePending.current, null);
console.log('Quote input ordering: serialized writes, superseded edits and reverting an in-flight edit passed.');
