// THE NEW DECK (user, 2026-11-24). Lifts buildDeck out of scene.html and checks
// where the posts stand: under wall B's unit frames and its corners, the same
// row against the house, one extra under A and C on a gable, never over 8 ft.
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "../scene.html"), "utf8").replace(/\r\n/g, "\n");
const pnp = fs.readFileSync(path.join(__dirname, "../pnp.js"), "utf8");
const server = fs.readFileSync(path.join(__dirname, "../server.js"), "utf8").replace(/\r\n/g, "\n");

const lift = (name) => {
  const a = src.indexOf(`      function ${name}(`);
  assert(a > 0, name);
  return src.slice(a, src.indexOf("\n      }\n", a) + 8);
};
// A minimal THREE: positions and tags are all this reads.
class Node {
  constructor() {
    this.children = []; this.userData = {};
    this.position = { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } };
    this.rotation = { x: 0, y: 0, z: 0 };
  }
  add(o) { this.children.push(o); o.parent = this; }
}
const ctx = {
  THREE: {
    Group: Node,
    Mesh: class extends Node {},
    PlaneGeometry: class {},
  },
  solidMat: (hex) => ({ hex }), darken: (h) => h, latticeMat: () => ({}),
  box: (w, h, d, mat, x, y, z) => { const n = new Node(); n.size = [w, h, d]; n.mat = mat; n.position.set(x, y, z); return n; },
  CORNER_HALF: 0.1, FRAME_TAN: 0xdccfb0, DECK_WOOD: 1, DECK_RIM: 0.85, DECK_POST: 0.46, Math,
  unitLayoutFt: (w) => { let x = 0; return w.units.map((u) => { const s = { x0: x, x1: (x += u) }; return s; }); },
};
vm.createContext(ctx);
vm.runInContext(lift("deckSkirt") + lift("buildDeck"), ctx);
const all = (g, t, out = []) => { for (const c of g.children) { if (c.userData[t]) out.push(c); all(c, t, out); } return out; };
const spec = (id, units) => ({ wall_id: id, units });
const D0 = { elevIn: 60, lattice: null, skirting: null, skirtBoard: false, brace: false, sidePosts: false, bWidthIn: 168 };
const build = (o = {}, deck = {}) => ctx.buildDeck({
  W: 14, D: 12, E: 5, fc: 0xffffff, jogL: 0, jogR: 0, single: false,
  specs: { left: spec("A", [6, 6]), front: spec("B", [4, 6, 4]), right: spec("C", [6, 6]) },
  ...o, deck: { ...D0, ...deck },
});
const posts = (g) => all(g, "isDeckPost").map((p) => [+p.position.x.toFixed(2), +p.position.z.toFixed(2)]);
const r = (n) => +n.toFixed(2);

// Studio: B's row is the two corners and the frames at 4 and 10; same row at the house.
let p = posts(build());
assert.deepEqual(p.filter(([, z]) => z > 6).map(([x]) => x).sort((a, b) => a - b), [0.23, 4, 10, r(14 - 0.23)]);
assert.deepEqual(p.filter(([, z]) => z < 6).map(([x]) => x).sort((a, b) => a - b), [0.23, 4, 10, r(14 - 0.23)]);
assert.equal(p.length, 8, "nothing under A or C on a studio");

// Gable: one more under A and C, at the frame nearest the middle.
p = posts(build({}, { sidePosts: true }));
assert.equal(p.length, 10);
assert.ok(p.some(([x, z]) => x === 0.23 && z === 6) && p.some(([x, z]) => x === r(14 - 0.23) && z === 6));

// Never over 8 ft, in the rep's own feet even when the fit rescaled the wall.
const wide = { left: null, front: spec("B", [14]), right: null };
assert.equal(posts(build({ specs: wide })).filter(([, z]) => z > 6).length, 3, "14 ft span gets a middle post");
assert.equal(posts(build({ specs: wide }, { bWidthIn: 96 })).filter(([, z]) => z > 6).length, 2, "8 ft drawn as 14 does not");

// The B+C pair: B runs along the LEFT, with the house at the right.
p = posts(build({ specs: { left: spec("B", [6, 6]), front: spec("C", [7, 7]), right: null } }));
assert.deepEqual(p.filter(([x]) => x < 1).map(([, z]) => z).sort((a, b) => a - b), [0.23, 6, r(12 - 0.23)]);
assert.equal(p.filter(([x]) => x > 13).length, 3);

// Y braces: B only, none past a corner. A jogged side's house post follows the house.
assert.equal(all(build({}, { brace: true }), "isDeckBrace").length, 6, "4 posts, inward only at the corners");
assert.equal(all(build(), "isDeckBrace").length, 0);
assert.ok(posts(build({ jogL: 4 })).some(([x, z]) => x === 0.23 && z === r(4.23)));

// Skirting closes every drawn side; the skirt board is a foot, in the frame's trim.
assert.equal(all(build({}, { lattice: "wood" }), "isLattice").length, 3);
const v = all(build({}, { skirting: "vertical" }), "isSkirtBoard"), h = all(build({}, { skirting: "horizontal" }), "isSkirtBoard");
assert.ok(v[0].size[1] > 3 && v[0].size[0] < 1, "vertical boards stand up");
assert.ok(h[0].size[0] > 10 && h[0].size[1] < 1, "horizontal boards lie along the side");
const bd = all(build({ fc: 0x3e2810 }, { skirtBoard: true }), "isDeckBoard");
assert.equal(bd.length, 3);
assert.ok(bd.every((b) => b.size[1] === 1 && b.mat.hex === 0xdccfb0), "a foot tall; bronze gets tan");
assert.ok(posts(build({ single: true, specs: { front: spec("B", [7, 7]) } })).length === 3, "a nook has a front row only");

// The camera may be below a raised floor, the elevation is set on EVERY solve,
// and the shadow and the viewer's lawn go down with the ground.
assert.match(pnp, /const minY = 1 - DECK_FT;/);
assert.match(server, /setDeckElevation\(deck \? deck\.elevIn \/ 12 : 0\);/);
assert.match(src, /shadow\.position\.y -= deckE;/);
assert.match(src, /-0\.02 - \(dims\.deckE \|\| 0\)/);
console.log("deck: posts follow B's frames and the house, 8 ft max, gable extras, braces, skirting");
