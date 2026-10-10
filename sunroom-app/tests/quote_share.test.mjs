import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);
const source = readFileSync(new URL('./app/quote.tsx', APP_ROOT), 'utf8');
const handler = source.match(/  const handleShare = async \(\) => \{[\s\S]*?\n  \};/)[0];
async function run(navigator) {
  const notices = [];
  let busy;
  const deps = { sessionId: 'saved', sharing: false, shareToken: 'token', shareBusyRef: { current: false },
    setSharing: value => { busy = value; }, shareUrlFor: () => 'https://example.test/share/token',
    Platform: { OS: 'web' }, globalThis: { navigator }, notice: (...args) => notices.push(args) };
  await new Function(...Object.keys(deps), ts.transpileModule(handler, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText + ';return handleShare();')(...Object.values(deps));
  assert.equal(busy, false);
  return notices;
}
assert.deepEqual(await run({ share: async () => {} }), []);
assert.deepEqual(await run({ share: async () => { throw { name: 'AbortError' }; }, clipboard: { writeText: () => assert.fail('Cancellation must not copy') } }), []);
let copied;
const fallback = await run({ share: async () => { throw new Error('activation expired'); }, clipboard: { writeText: async url => { copied = url; } } });
assert.equal(copied, 'https://example.test/share/token');
assert.equal(fallback[0][1], 'Link copied');
for (const nav of [{}, { clipboard: { writeText: async () => { throw new Error('denied'); } } }]) {
  const result = await run(nav);
  assert.equal(result[0][1], 'Share link ready');
  assert.ok(result[0][0].includes('https://example.test/share/token'));
}
console.log('Quote sharing: success, cancellation, clipboard fallback, missing and denied clipboard passed.');

const stop = source.match(/  const handleStopSharing = \(\) => \{[\s\S]*?\n  \};/)[0];
let confirm, finish, fail = false, calls = 0, token = 'active', revoking;
const stopNotices = [];
const busy = { current: false };
const stopDeps = {
  sessionId: 'saved', shareBusyRef: busy,
  confirmLeave: (_message, action) => { confirm = action; },
  setRevoking: value => { revoking = value; },
  revokeShareLink: async () => { calls++; if (fail) throw new Error('offline'); await new Promise(resolve => { finish = resolve; }); },
  setShareToken: value => { token = value; }, notice: (...args) => stopNotices.push(args), console: { warn() {} },
};
const stopSharing = new Function(...Object.keys(stopDeps), ts.transpileModule(stop, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText + ';return handleStopSharing;')(...Object.values(stopDeps));
stopSharing();
assert.equal(calls, 0, 'Must wait for confirmation');
const pending = confirm();
await confirm();
assert.equal(calls, 1, 'Duplicate confirmation must not duplicate request');
assert.equal(revoking, true);
finish(); await pending;
assert.equal(token, null);
assert.equal(busy.current, false);
token = 'active'; fail = true;
stopSharing(); await confirm();
assert.equal(token, 'active', 'Failed revocation must preserve active link');
assert.equal(revoking, false);
assert.equal(busy.current, false);
assert.match(stopNotices[0][0], /may still be active/);
console.log('Stop sharing: confirmation, duplicate prevention, success, failure and retry reset passed.');
