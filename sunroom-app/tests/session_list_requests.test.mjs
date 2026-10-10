import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);
const source = readFileSync(new URL('./app/(tabs)/index.tsx', APP_ROOT), 'utf8');
const start = source.indexOf('    const request = ++listRequest.current;');
const end = source.indexOf('  }, [repScope, isAdmin]);', start);
assert.ok(start > 0 && end > start);
const body = ts.transpileModule(`async function fetchSessions(sync = false) {${source.slice(start, end)}}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
const listRequest = { current: 0 }, loadedScope = { current: null };
const state = {};
function fetcher(scope) {
  let resolve, reject;
  const response = new Promise((yes, no) => { resolve = yes; reject = no; });
  const deps = { listRequest, loadedScope, repScope: scope, isAdmin: true,
    getMySessions: () => response, getAllSessions: () => response,
    getFullCatalog: async () => ({}), setSessions: value => { state.rows = value; },
    setLoading: value => { state.loading = value; }, setRefreshing: value => { state.refreshing = value; },
    setError: value => { state.error = value; } };
  return { run: new Function(...Object.keys(deps), body + ';return fetchSessions;')(...Object.values(deps)), resolve, reject };
}
const old = fetcher('mine'), latest = fetcher('all');
const first = old.run(), second = latest.run();
old.resolve(['old']); await first;
assert.equal(state.rows, undefined);
assert.equal(state.loading, true, 'Old request must not hide the new loading state');
latest.resolve(['new']); await second;
assert.deepEqual(state.rows, ['new']);
assert.equal(loadedScope.current, 'all');
assert.equal(state.loading, false);
const failing = fetcher('mine'), winning = fetcher('all');
const failure = failing.run(), success = winning.run();
winning.resolve(['latest']); await success;
failing.reject(new Error('Old error')); await failure;
assert.equal(state.error, null);
assert.deepEqual(state.rows, ['latest']);
console.log('Session list: stale success, stale failure and overlapping loading state passed.');
