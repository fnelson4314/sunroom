// Where the solid kneewall band STOPS at the ends of a wall.
//   node tests/test_kneewall_run.js
//
// This one line has now moved three times, twice in opposite directions, and
// each move fixed the previous one's symptom:
//
//   flush at 0     the band ran PAST the corner post and the repaint carried
//                  the siding round onto the next wall, burying a glass door
//                  (2026-08-19 / 2026-08-22, twice)
//   inset by sfw   fixed that, but units already start at `curX = fw`, so the
//                  two insets STACK and the band stopped 4in short of the post,
//                  leaving a bare strip of frame showing at every outer corner
//                  (user, 2026-09-17, circled in a screenshot)
//   at structFw    butts the post's inner face exactly — neither past it nor
//                  short of it
//
// Measured with the colour probe rather than reasoned about: corner post inner
// face 2.00in, band start 6.00in, gap 4.00in. Both earlier values are wrong and
// both look plausible in the source, so this pins the third.
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const src = fs.readFileSync(path.resolve(__dirname, "..", "scene.html"), "utf8");
// The run-building block inside buildWall.
const i = src.indexOf("const texturedLap = readsPixels();");
assert.ok(i > 0, "could not find the kneewall run block");
const block = src.slice(i, src.indexOf("// Kneewall band END CAPS", i));
assert.ok(block.length > 200, "could not isolate the kneewall run block");

// The outer ends land on the corner post, whose inner faces are at structFw and
// wallW - structFw. The post is drawn PROUD of the band (0.2 vs 0.16 deep), so
// stopping on it still reads as a termination — which is what the 2026-08-22
// fix was really buying, and what must not be lost by closing the gap.
assert.ok(
  /atWallStart\s*\?\s*endFw\[0\]\s*:/.test(block),
  "a run starting at the first unit must butt the corner post, not inset past it",
);
assert.ok(
  /atWallEnd\s*\?\s*wallW - endFw\[1\]\s*:/.test(block),
  "a run ending at the last unit must butt the far corner post",
);

// INTERNAL ends keep the side-frame inset. Those abut a door jamb or a glass
// kneewall and get the end cap; pushing them to the corner post would run the
// band across a doorway, which is the failure the end caps exist to prevent.
assert.ok(
  /unitSpans\[i\]\.x0 \+ sfwOf\(i\)/.test(block) && /unitSpans\[j\]\.x1 - sfwOf\(j\)/.test(block),
  "internal run ends must still inset by the unit's side frame",
);

// And the stacking bug itself: the outer end must not be expressed in terms of
// the unit span, whose outer end sits under the corner post.
assert.ok(
  !/const x0 = unitSpans\[i\]\.x0 \+ sfwOf\(i\);/.test(block),
  "the outer end must not be derived from the unit span — that is what stacked the two insets",
);
console.log("kneewall run: outer ends butt the corner post, internal ends keep the frame inset");
