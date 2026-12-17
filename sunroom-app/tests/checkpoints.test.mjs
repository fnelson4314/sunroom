import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import React from "react";
import { act, create } from "react-test-renderer";
import ts from "typescript";

// Paths in this test are relative to the app root (sunroom-app/).
const APP_ROOT = new URL("../", import.meta.url);

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const require = createRequire(APP_ROOT);
const source = readFileSync(new URL("./components/CheckpointStrip.tsx", APP_ROOT), "utf8");
const code = ts.transpileModule(source, { compilerOptions: {
  jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS,
} }).outputText;
const priceModule = {exports:{}};
new Function('exports', ts.transpileModule(readFileSync(new URL('./utils/designComparison.ts',APP_ROOT),'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText)(priceModule.exports);
const {savedPrice, comparisonPrice, designHighlights} = priceModule.exports;
const first = {selectedProductLine:{name:"Screen room",wall_system:"2_inch"},roofStyle:"studio",wallColor:"white",screenRoom:{walls:[{id:"A",widthIn:"120",heightIn:"96"}],kneewall:{enabled:true,heightIn:"24"}}};
const second = structuredClone(first);
second.wallColor="bronze";
second.screenRoom.kneewall.walls=[];
second.screenRoom.walls[0].widthIn="144";
const snapshot=JSON.stringify(first);
const highlights=designHighlights(first,second);
assert.ok(highlights.includes("Frame color: White → Bronze"));
assert.ok(highlights.includes("Wall A width: 120 in → 144 in"));
assert.ok(highlights.some(line=>line.includes("Walls A · 24 in high → No walls selected")));
assert.equal(JSON.stringify(first),snapshot,"comparison never mutates saved configuration");
assert.ok(designHighlights(null,second)[0].includes("unavailable"));
assert.ok(designHighlights(first,first)[0].includes("Other options may differ"));
const detailsA = structuredClone(first);
detailsA.selectedProductLine.product_name = "Screen room";
detailsA.screenRoom.walls[0].unitTypes = ["screen", "screen"];
detailsA.screenRoom.kneewall.solidStyle = "panel";
detailsA.screenRoom.transom = {enabled:false,heightIn:"12"};
const detailsB = structuredClone(detailsA);
detailsB.selectedProductLine.product_name = "Premium screen room";
detailsB.screenRoom.walls[0].unitTypes = ["screen", "door"];
detailsB.screenRoom.kneewall.solidStyle = "vinyl";
detailsB.screenRoom.transom.enabled = true;
const expanded = designHighlights(detailsA,detailsB);
assert.ok(expanded.includes("Product: Screen room → Premium screen room"));
assert.ok(expanded.includes("Wall A door openings: 0 → 1"));
assert.ok(expanded.includes("Kneewall material: Panel → Vinyl"));
assert.ok(expanded.includes("Transom screen: Off → On · 12 in high"));
delete detailsA.screenRoom.walls[0].unitTypes;
assert.ok(!designHighlights(detailsA,detailsB).some(line=>line.includes("door openings")),"missing door data must not imply zero doors");
detailsA.screenRoom.kneewall.enabled = false;
assert.ok(!designHighlights(detailsA,detailsB).some(line=>line.startsWith("Kneewall material")),"inactive material is not a real material change");
assert.equal(savedPrice(0),'$0');
assert.equal(savedPrice(null),'Price unavailable');
assert.equal(savedPrice(NaN),'Price unavailable');
assert.equal(comparisonPrice({label:'Original',total_price:100},{label:'Upgrade',total_price:125.25}),'Upgrade is $25.25 more than Original.');
assert.equal(comparisonPrice({label:'Original',total_price:100},{label:'Basic',total_price:0}),'Basic is $100 less than Original.');
assert.equal(comparisonPrice({label:'Original',total_price:0},{label:'Other',total_price:0}),'Both designs have the same saved price.');
assert.ok(comparisonPrice({label:'Original',total_price:null},{label:'Other',total_price:100}).includes('needed for both'));
const notices = [], renames = [];
let failLoad = true, loads = 0;
const checkpoint = {id:'one',label:'Original',created_at:'2026-09-07T12:00:00Z',total_price:0,render_url:'image'};
const tokens = new Proxy(() => 16, { get: () => tokens });
const module = {exports:{}};
new Function('require','module','exports',code)((name)=>{
  if(name==='react-native') return {ActivityIndicator:'Loading',Image:'Image',Modal:'Modal',Pressable:'Pressable',ScrollView:'ScrollView',Text:'Text',TextInput:'TextInput',View:'View',StyleSheet:{create:s=>s},useWindowDimensions:()=>({width:1024})};
  if(name.includes('services/api')) return {getSession:async()=>{loads++;if(failLoad) throw new Error('offline');return {checkpoints:[checkpoint],active_checkpoint:'one'};},renameCheckpoint:async(...args)=>{renames.push(args);throw new Error('offline');}};
  if(name.includes('utils/designComparison')) return priceModule.exports;
  if(name.includes('utils/confirm')) return {notice:(...args)=>notices.push(args)};
  if(name.includes('constants/')) return new Proxy({}, {get:()=>tokens});
  if(name.includes('ui/Button')) return {default:'Button'};
  if(name.includes('ui/Icon')) return {default:'Icon'};
  if(name.includes('ZoomPhoto')) return {default:({children})=>children};
  if(name.includes('utils/selectAll')) return {selectAll:{},selectAllOnFocus:()=>{}};
  if(name.includes('ui/Money')) return {default:({text})=>text,PRICE_MASK:'$ - - -',useHidePrices:()=>false};
  return require(name);
},module,module.exports);
let tree;
await act(async()=>{tree=create(React.createElement(module.exports.default,{sessionId:'session',onActivated:()=>assert.fail('rename must never activate a design')}));});
const text=()=>tree.root.findAllByType('Text').map(n=>n.props.children).flat().map(c=>c?.props?.text ?? c).join(' '); // a <Money> child reads as its price
assert.ok(text().includes('Saved designs could not be loaded'));
assert.equal(tree.root.findAllByType('Pressable').length,0);
failLoad=false;
await act(async()=>tree.root.findAllByType('Button').find(b=>b.props.label==='Retry').props.onPress());
assert.equal(loads,2);
assert.ok(text().includes('Current · Original'));
assert.ok(text().includes('$0'));
assert.equal(tree.root.findAllByType('Button').filter(b=>b.props.label==='Compare').length,0);
assert.equal(tree.root.findAllByType('Pressable').find(p=>p.props.accessibilityLabel==='Switch to Original').props.accessibilityState.selected,true);
await act(()=>tree.root.findAllByType('Pressable').find(p=>p.props.accessibilityLabel==='Rename Original').props.onPress());
await act(()=>tree.root.findByType('TextInput').props.onChangeText('Alternative'));
await act(async()=>tree.root.findByType('TextInput').props.onSubmitEditing());
assert.equal(renames.length,1);
assert.ok(text().includes('Current · Original'));
assert.equal(notices.length,1);
// The LAST version offers no delete: the server refuses it (the editor would
// re-seed it on the next load), so a button here could only ever fail.
assert.equal(tree.root.findAllByType('Pressable').filter(p=>String(p.props.accessibilityLabel).startsWith('Delete')).length,0);
await act(()=>tree.unmount());

// ── Deleting a version ──────────────────────────────────────────────────────
// Two rules, and the second one is the whole risk in this feature: deleting the
// CURRENT version re-points the row at the survivor, so the editor's gallery has
// to follow. Deleting any other one must leave the live design alone.
const two = [
  {id:'v1',label:'V1',created_at:'2026-09-07T12:00:00Z',total_price:100,render_url:'a',render_urls:['a'],render_key:'key-a'},
  {id:'v2',label:'V2',created_at:'2026-09-07T13:00:00Z',total_price:200,render_url:'b',render_urls:['b'],render_key:'key-b'},
];
const deletes = [], activations = [], notices2 = [];
let failDelete = false;
const mod2 = {exports:{}};
new Function('require','module','exports',code)((name)=>{
  if(name==='react-native') return {ActivityIndicator:'Loading',Image:'Image',Modal:'Modal',Pressable:'Pressable',ScrollView:'ScrollView',Text:'Text',TextInput:'TextInput',View:'View',StyleSheet:{create:s=>s},useWindowDimensions:()=>({width:1024})};
  if(name.includes('services/api')) return {
    getSession:async()=>({checkpoints:two.map(c=>({...c})),active_checkpoint:'v2'}),
    deleteCheckpoint:async(sessionId,id)=>{
      deletes.push(id);
      if(failDelete) throw new Error('offline');
      const remaining = two.filter(c=>c.id!==id).map(c=>({...c}));
      const active = id==='v2' ? remaining[remaining.length-1] : two[1];
      return {checkpoints:remaining,active_checkpoint:active.id,render_url:active.render_url,render_urls:active.render_urls,total_price:active.total_price};
    },
  };
  if(name.includes('utils/designComparison')) return priceModule.exports;
  // Confirm by running the confirmed branch: the dialog itself is DialogHost's
  // job and is pinned elsewhere. What matters here is what happens after "yes".
  if(name.includes('utils/confirm')) return {notice:(...args)=>notices2.push(args),confirmLeave:(_m,onConfirm)=>onConfirm()};
  if(name.includes('constants/')) return new Proxy({}, {get:()=>tokens});
  if(name.includes('ui/Button')) return {default:'Button'};
  if(name.includes('ui/Icon')) return {default:'Icon'};
  if(name.includes('ZoomPhoto')) return {default:({children})=>children};
  if(name.includes('utils/selectAll')) return {selectAll:{},selectAllOnFocus:()=>{}};
  if(name.includes('ui/Money')) return {default:({text})=>text,PRICE_MASK:'$ - - -',useHidePrices:()=>false};
  return require(name);
},mod2,mod2.exports);

let tree2;
await act(async()=>{tree2=create(React.createElement(mod2.exports.default,{sessionId:'session',onActivated:(urls,key,live)=>activations.push([urls,key,live])}));});
const press=(label)=>tree2.root.findAllByType('Pressable').find(p=>p.props.accessibilityLabel===label);
const text2=()=>tree2.root.findAllByType('Text').map(n=>n.props.children).flat().map(c=>c?.props?.text ?? c).join(' '); // a <Money> child reads as its price
assert.ok(text2().includes('Current · V2'));

// A failed delete reports and changes nothing.
failDelete = true;
await act(async()=>press('Delete V1').props.onPress());
assert.equal(notices2.length,1);
assert.ok(text2().includes('V1')&&text2().includes('Current · V2'));
failDelete = false;

// Deleting a version that is NOT current: the live design is untouched, so the
// gallery must not be swapped underneath the rep.
await act(async()=>press('Delete V1').props.onPress());
assert.deepEqual(deletes,['v1','v1']);
assert.ok(!text2().includes('V1'));
assert.ok(text2().includes('Current · V2'));
assert.deepEqual(activations,[],'deleting another version must not re-activate anything');
await act(()=>tree2.unmount());

// Deleting the CURRENT version: the survivor becomes live and the editor is
// told, with ITS render key -- carrying the deleted one's key forward would
// make Generate think the restored config had already been rendered.
const activations3 = [];
let tree3;
await act(async()=>{tree3=create(React.createElement(mod2.exports.default,{sessionId:'session',onActivated:(urls,key,live)=>activations3.push([urls,key,live])}));});
await act(async()=>tree3.root.findAllByType('Pressable').find(p=>p.props.accessibilityLabel==='Delete V2').props.onPress());
// The third argument is WHICH render is live on the row now. Without it the
// editor opens on the survivor's first render while the home card, the quote
// and the customer's page all show the one it actually restored.
assert.deepEqual(activations3,[[['a'],'key-a','a']]);
const text3=tree3.root.findAllByType('Text').map(n=>n.props.children).flat().map(c=>c?.props?.text ?? c).join(' '); // a <Money> child reads as its price
assert.ok(text3.includes('Current · V1')&&!text3.includes('V2'));
// One left, so the delete affordance is gone again.
assert.equal(tree3.root.findAllByType('Pressable').filter(p=>String(p.props.accessibilityLabel).startsWith('Delete')).length,0);
await act(()=>tree3.unmount());

console.log('Saved designs: first version visible, current identified, zero price preserved, failed rename restored and reported; delete keeps the current design paired.');
