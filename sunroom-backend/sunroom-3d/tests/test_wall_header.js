// THE HEADER between the glass and a new roof (user, 2026-11-25). Structural:
// every place that has to move with it, because one left behind shows only as
// rails that miss each other around a corner.
const assert = require("node:assert");
const src = require("fs").readFileSync(require("path").join(__dirname, "../scene.html"), "utf8");
const has = (re, why) => assert.match(src, re, why);
has(/roofStyle === "studio" \|\| roofStyle === "gable"\)\s*\? 0\.35\s*: 0;/, "new roofs only");
has(/!singleWall && !roofOnly && \(roofStyle/, "not a nook, not a cover");
has(/const head = flatH > 0 \|\| openTop \? 0 : Math\.min\(HEAD_FT/, "not over a gable/wing base");
has(/const panelH = unitH - fw \* 2 - head;/, "the panels stop under it");
has(/uw,\s*panelH,\s*fw,/, "and are built at that height");
has(/: panelH \* 0\.22;/, "the kneewall fallback reads the same height as buildPanel");
has(/topRailW = \(roofStyle === "under_existing" \? fw : structFw\) \+ head - wingDrop;/, "drawn as frame");
has(/\* 2 - HEAD_FT\) \* 0\.18/, "the fallback transom is measured off the shorter panel");
has(/structFwFt \/ 2 \+ HEAD_FT;/, "glass: the pentagon base follows the transom rail");
has(/otherT > 0 \? otherT \+ HEAD_FT : 0;/, "screen: the same");
has(/lowY = drop > 0 \? wallH - drop : wallH \+ lift;/, "the lowered wing still comes to a point: a triangle, never a trapezoid");
has(/baseY = wallH - flatH - drop;/, "its base is that same line");
has(/unitH - wingDrop - topRailW/, "and the rail sits under it");
console.log("wall header: frame between the glass and a new roof, and everything that moves with it");
