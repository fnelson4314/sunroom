import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

const source = readFileSync(new URL("./app/quote.tsx", APP_ROOT), "utf8");
const escapeModule = {};
new Function("exports", ts.transpileModule(readFileSync(new URL("./utils/escapeHtml.ts", APP_ROOT), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText)(escapeModule);
const photoStart = source.indexOf("    const photosHTML =");
const photoEnd = source.indexOf("    return `<!DOCTYPE html>", photoStart);
const photos = new Function("beforeDataUri", "afterDataUri", "escapeHtml",
  source.slice(photoStart, photoEnd) + ";return photosHTML;");
const originalOnly = photos('house.jpg?name="Smith"&view=front', "", escapeModule.escapeHtml);
assert.ok(originalOnly.includes("ORIGINAL HOUSE PHOTO"));
assert.ok(!originalOnly.includes("AI DESIGN VISUALIZATION"));
assert.ok(originalOnly.includes("&quot;Smith&quot;&amp;view=front"));
assert.ok(originalOnly.includes("object-fit:contain"));
assert.equal(photos("", "", escapeModule.escapeHtml), "");
const afterOnly = photos("", "render.jpg", escapeModule.escapeHtml);
assert.ok(afterOnly.includes("AI DESIGN VISUALIZATION"));
assert.ok(photos("house.jpg", "render.jpg", escapeModule.escapeHtml).includes("photos-grid"));
const print = source.match(/  const handlePrint = async \(\) => \{[\s\S]*?\n  \};/)[0];
const code = ts.transpileModule(print, {compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
const outputBusyRef = {current:false};
let printing=false, calls=0, fail=false, release;
const notices=[];
const run = new Function("outputBusyRef","setPrinting","toBase64DataUri","beforeUrl","afterUrl","buildQuoteHTML","printHtmlWeb","Print","notice","openProposalWindow",code+";return handlePrint;")(
  outputBusyRef, value=>{printing=value;}, async uri=>uri, "before", "after",
  ()=>"proposal", ()=>false,
  {printAsync:async()=>{calls++;if(fail)throw new Error("Printer unavailable");await new Promise(resolve=>{release=resolve;});}},
  (...args)=>notices.push(args),
  ()=>null,
);
const first=run();
await new Promise(resolve => setImmediate(resolve));
await run();
assert.equal(calls,1);
assert.equal(printing,true);
release(); await first;
assert.equal(printing,false);
assert.equal(outputBusyRef.current,false);
fail=true; await run();
assert.equal(notices[0][0],"Printer unavailable");
assert.equal(outputBusyRef.current,false);
assert.equal(printing,false);
const printUtil = readFileSync(new URL("./utils/printWindow.ts", APP_ROOT), "utf8");
const web = printUtil.match(/function openProposalWindow[\s\S]*?\n}/)[0];
const webCode=ts.transpileModule(web,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
const blocked=new Function("Platform","window",webCode+";return openProposalWindow;")({OS:"web"},{open:()=>null});
assert.throws(()=>blocked("proposal"),/blocked/);
// Exercise both actual handlers: reserve synchronously, then finish in that window.
for (const name of ['handlePrint', 'handleExportPDF']) {
  const handler = source.match(new RegExp(`  const ${name} = async \\(\\) => \\{[\\s\\S]*?\\n  \\};`))[0];
  const events = [];
  const popup = { close: () => events.push('close') };
  let finishImage;
  const image = new Promise(resolve => { finishImage = resolve; });
  const deps = {
    outputBusyRef: { current: false }, setPrinting() {}, setExporting() {},
    openProposalWindow: () => { events.push('open'); return popup; },
    toBase64DataUri: () => { events.push('image'); return image; },
    beforeUrl: 'before', afterUrl: 'after', buildQuoteHTML: () => 'proposal',
    printHtmlWeb: (html, target) => { assert.equal(target, popup); events.push('print'); return true; },
    notice() {},
  };
  const invoke = new Function(...Object.keys(deps), ts.transpileModule(handler, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText + `;return ${name};`)(...Object.values(deps));
  const pending = invoke();
  assert.deepEqual(events, ['open', 'image', 'image']);
  finishImage('data:image');
  await pending;
  assert.deepEqual(events, ['open', 'image', 'image', 'print']);
  assert.equal(deps.outputBusyRef.current, false);
}
console.log("Proposal output: overlapping print requests blocked, failures reported, retry state reset, blocked popup cannot print app screen.");

const printerSource = printUtil.match(/async function printHtmlWeb[\s\S]*?\n}/)[0];
let fitted = 0;
const printer = new Function('fitProposalPages', ts.transpileModule(printerSource, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText + ';return printHtmlWeb;')(() => { fitted++; });
let ready, printed = 0;
const photo = { decode: () => new Promise(resolve => { ready = resolve; }) };
const popup = { closed: false, document: { open() {}, write() {}, close() {}, images: [photo] }, focus() {}, print() { printed++; } };
const preparing = printer('proposal', popup);
assert.equal(printed, 0);
assert.equal(fitted, 0, 'Pages are fitted only once the photos have decoded');
ready(); await preparing;
assert.equal(printed, 1);
assert.equal(fitted, 1, 'Page 1 is fitted before printing');
popup.document.images = [{ decode: async () => { throw new Error('broken image'); } }];
await assert.rejects(printer('proposal', popup), /photos could not finish loading/);
assert.equal(printed, 1, 'Failed photos must not print an incomplete proposal');
popup.document.images = [];
await printer('proposal', popup);
assert.equal(printed, 2, 'Photo-free proposals still print');
popup.closed = true;
await assert.rejects(printer('proposal', popup), /window was closed/);
assert.equal(await printer('proposal', null), false, 'Native path remains available');
console.log('Web proposal: waits for decoded photos, reports failures, supports no photos and closed window.');
