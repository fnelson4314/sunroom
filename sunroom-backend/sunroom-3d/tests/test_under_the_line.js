// UNDER AN EXISTING ROOF THE TOP OF THE ROOM IS THE TRACED ROOFLINE
// (2026-11-03). Two rules, each on a real capture:
//  - 5d4f7c79 (a real bump-out): the fit puts its walls above the line, so
//    solveScene lowers the build to it (traceFloorHeight) instead of letting
//    the clip slice the transom.
//  - d1ad538b (unequal sides, straight house): the short side is NOT a
//    bump-out; read that way the fit stretched the room and tilted wall B.
//    Solved straight it lands at the tape sizes, under the line, unlowered.
//
//   node tests/test_under_the_line.js
const assert = require("node:assert");
const { solveScene, traceFloorHeight } = require("../server.js");
process.removeAllListeners("uncaughtException");
process.on("uncaughtException", (e) => { console.error(e); process.exit(1); });
process.removeAllListeners("unhandledRejection");
process.on("unhandledRejection", (e) => { console.error(e); process.exit(1); });

const BUMP = {"photoW": 1280, "photoH": 720, "pts": [[0.2245639534883721, 0.38501677073660234], [0.721172480620155, 0.2756283125109348], [0.7284399224806202, 0.787256219487679], [0.22214147286821706, 0.7123208189708832], [0.6029554263565892, 0.8587463142335877], [0.15237403100775193, 0.7114594925281613]], "threeWall": true, "singleWall": false, "wallData": "[{\"id\": \"A\", \"units\": 1, \"widthIn\": \"29\", \"heightIn\": \"96\", \"frameKeep\": [false, true], \"gableGlass\": null, \"panelTypes\": [\"fixed_tk\"], \"unitLocked\": [false], \"unitWidths\": [\"21\"], \"frameWidths\": [\"\", \"8\"], \"splitTransom\": false, \"splitKneewall\": false, \"unitMaterials\": [{\"transom\": \"glass\", \"kneewall\": \"glass\", \"kneewallSolidStyle\": \"panel\", \"transomSolidStyle\": \"panel\"}], \"unitSlideDirs\": [\"right\"], \"unitDoorStyles\": [\"sliding\"], \"solidPanelMaterial\": \"panel\", \"unitTransomHeights\": [\"\"], \"unitKneewallHeights\": [\"\"]}, {\"id\": \"B\", \"units\": 4, \"widthIn\": \"264\", \"heightIn\": \"96\", \"frameKeep\": [true, false, true, false, true], \"gableGlass\": null, \"panelTypes\": [\"oper_tk\", \"oper_tk\", \"oper_tk\", \"oper_tk\"], \"unitLocked\": [false, false, false, false], \"unitWidths\": [\"60\", \"60\", \"60\", \"60\"], \"frameWidths\": [\"8\", \"\", \"8\", \"\", \"8\"], \"splitTransom\": false, \"splitKneewall\": true, \"unitMaterials\": [{\"transom\": \"glass\", \"kneewall\": \"glass\", \"kneewallSolidStyle\": \"panel\", \"transomSolidStyle\": \"panel\"}, {\"transom\": \"glass\", \"kneewall\": \"glass\", \"kneewallSolidStyle\": \"panel\", \"transomSolidStyle\": \"panel\"}, {\"transom\": \"glass\", \"kneewall\": \"glass\", \"kneewallSolidStyle\": \"panel\", \"transomSolidStyle\": \"panel\"}, {\"transom\": \"glass\", \"kneewall\": \"glass\", \"kneewallSolidStyle\": \"panel\", \"transomSolidStyle\": \"panel\"}], \"unitSlideDirs\": [\"right\", \"right\", \"left\", \"right\"], \"unitDoorStyles\": [\"sliding\", \"sliding\", \"sliding\", \"sliding\"], \"solidPanelMaterial\": \"panel\", \"unitTransomHeights\": [\"\", \"\", \"\", \"\"], \"unitKneewallHeights\": [\"\", \"\", \"\", \"\"]}, {\"id\": \"C\", \"units\": 2, \"widthIn\": \"65\", \"heightIn\": \"96\", \"frameKeep\": [true, false, false], \"gableGlass\": null, \"panelTypes\": [\"door_t\", \"fixed_tk\"], \"unitLocked\": [true, true], \"unitWidths\": [\"36\", \"21\"], \"frameWidths\": [\"8\", \"\", \"\"], \"splitTransom\": false, \"splitKneewall\": false, \"unitMaterials\": [{\"transom\": \"glass\", \"kneewall\": \"glass\", \"kneewallSolidStyle\": \"panel\", \"transomSolidStyle\": \"panel\"}, {\"transom\": \"glass\", \"kneewall\": \"glass\", \"kneewallSolidStyle\": \"panel\", \"transomSolidStyle\": \"panel\"}], \"unitSlideDirs\": [\"right\", \"right\"], \"unitDoorStyles\": [\"entry\", \"entry\"], \"unitHandleSides\": [\"right\", \"right\"], \"solidPanelMaterial\": \"panel\", \"unitTransomHeights\": [\"\", \"\"], \"unitKneewallHeights\": [\"\", \"\"]}]", "wallSystem": "4_inch", "wallColor": "bronze", "roofStyle": "under_existing", "mountHeight": "0.0", "projectionDistance": "", "wallCombo": "BC", "includeGableWings": false, "roofline": [[0.2245639534883721, 0.38501677073660234], [0.15711241883116883, 0.3717532467532468], [0.6009030032467533, 0.17775974025974026], [0.721172480620155, 0.2756283125109348]], "roofPts": null, "repaintMode": "gpt"};
const STRAIGHT = {"photoW": 960, "photoH": 1280, "pts": [[0.5346320346320347, 0.44237012987012986], [0.8320190233716585, 0.4236987116464606], [0.8355829542800931, 0.5945926259358235], [0.5367965367965369, 0.588474025974026], [0.40259740259740256, 0.6818181818181818], [0.10606060606060616, 0.6306818181818182]], "threeWall": true, "singleWall": false, "wallData": "[{\"id\": \"A\", \"units\": 3, \"widthIn\": \"180\", \"heightIn\": \"102\", \"gableGlass\": null, \"panelTypes\": [\"oper_tk\", \"oper_tk\", \"fixed_tk\"], \"unitLocked\": [true, true, false], \"unitWidths\": [\"60\", \"84\", \"20\"], \"frameWidths\": [\"\", \"8\", \"\", \"8\"], \"splitTransom\": false, \"splitKneewall\": false, \"unitMaterials\": [{\"transom\": \"glass\", \"kneewall\": \"solid\", \"kneewallSolidStyle\": \"hardieboard\", \"transomSolidStyle\": \"panel\"}, {\"transom\": \"glass\", \"kneewall\": \"solid\", \"kneewallSolidStyle\": \"hardieboard\", \"transomSolidStyle\": \"panel\"}, {\"transom\": \"glass\", \"kneewall\": \"solid\", \"kneewallSolidStyle\": \"hardieboard\", \"transomSolidStyle\": \"panel\"}], \"unitSlideDirs\": [\"left\", \"right\", \"right\"], \"unitDoorStyles\": [\"sliding\", \"sliding\", \"sliding\"], \"solidPanelMaterial\": \"panel\", \"unitTransomHeights\": [\"\", \"\", \"\"], \"unitKneewallHeights\": [\"\", \"\", \"\"]}, {\"id\": \"B\", \"units\": 2, \"widthIn\": \"180\", \"heightIn\": \"102\", \"gableGlass\": null, \"panelTypes\": [\"oper_tk\", \"oper_tk\"], \"unitLocked\": [false, false], \"unitWidths\": [\"82\", \"82\"], \"frameWidths\": [\"8\", \"\", \"8\"], \"splitTransom\": false, \"splitKneewall\": false, \"unitMaterials\": [{\"transom\": \"glass\", \"kneewall\": \"solid\", \"kneewallSolidStyle\": \"hardieboard\", \"transomSolidStyle\": \"panel\"}, {\"transom\": \"glass\", \"kneewall\": \"solid\", \"kneewallSolidStyle\": \"hardieboard\", \"transomSolidStyle\": \"panel\"}], \"unitSlideDirs\": [\"right\", \"right\"], \"unitDoorStyles\": [\"sliding\", \"sliding\"], \"solidPanelMaterial\": \"panel\", \"unitTransomHeights\": [\"\", \"\"], \"unitKneewallHeights\": [\"\", \"\"]}, {\"id\": \"C\", \"units\": 4, \"widthIn\": \"228\", \"heightIn\": \"102\", \"gableGlass\": null, \"panelTypes\": [\"fixed_tk\", \"door_t\", \"oper_tk\", \"fixed_tk\"], \"unitLocked\": [false, true, true, false], \"unitWidths\": [\"34\", \"84\", \"60\", \"34\"], \"frameWidths\": [\"8\", \"\", \"8\", \"\", \"\"], \"splitTransom\": false, \"splitKneewall\": false, \"unitMaterials\": [{\"transom\": \"glass\", \"kneewall\": \"solid\", \"kneewallSolidStyle\": \"hardieboard\", \"transomSolidStyle\": \"panel\"}, {\"transom\": \"glass\", \"kneewall\": \"glass\", \"kneewallSolidStyle\": \"hardieboard\", \"transomSolidStyle\": \"panel\"}, {\"transom\": \"glass\", \"kneewall\": \"solid\", \"kneewallSolidStyle\": \"hardieboard\", \"transomSolidStyle\": \"panel\"}, {\"transom\": \"glass\", \"kneewall\": \"solid\", \"kneewallSolidStyle\": \"hardieboard\", \"transomSolidStyle\": \"panel\"}], \"unitSlideDirs\": [\"right\", \"left\", \"right\", \"right\"], \"unitDoorStyles\": [\"sliding\", \"sliding\", \"sliding\", \"sliding\"], \"solidPanelMaterial\": \"panel\", \"unitTransomHeights\": [\"\", \"\", \"\", \"\"], \"unitKneewallHeights\": [\"\", \"\", \"\", \"\"]}]", "wallSystem": "4_inch", "wallColor": "tan", "roofStyle": "under_existing", "mountHeight": "0.0", "projectionDistance": "", "wallCombo": "BC", "includeGableWings": false, "roofline": [[0.5346320346320347, 0.44237012987012986], [0.09614643545279383, 0.4346820809248555], [0.3936416184971098, 0.38265895953757223], [0.8320190233716585, 0.4236987116464606]], "roofPts": null, "repaintMode": "gpt"};

async function solve(p) {
  const log = console.log, warn = console.warn, lines = [];
  console.log = console.warn = (...a) => lines.push(a.join(" "));
  try { return { s: await solveScene(JSON.parse(JSON.stringify(p))), lines }; }
  finally { console.log = log; console.warn = warn; }
}

(async () => {
  {
    const { s, lines } = await solve(BUMP);
    const { overPx } = traceFloorHeight(s.camParams, s.dims, s.combo, s.payload.roofline, s.photoW, s.photoH);
    assert.ok(lines.some((l) => /walls lowered under the traced line/.test(l)), "5d4f7c79 is lowered");
    assert.ok(overPx < 1.5, `no wall top above the line (${overPx.toFixed(1)}px)`);
    assert.strictEqual(s.payload.wallsToRoofEdge, false, "lowered walls keep the fill on");
    assert.ok(!lines.some((l) => /STRAIGHT house wall/.test(l)), "a real bump-out stays a bump-out");
  }
  {
    const { s, lines } = await solve(STRAIGHT);
    assert.ok(lines.some((l) => /STRAIGHT house wall/.test(l)), "d1ad538b reads as a straight house");
    assert.strictEqual(s.dims.wallW_B, 19, "drawn at the tape depth, not stretched");
    assert.strictEqual(s.dims.wallW_C, 15, "drawn at the tape width");
    assert.ok(s.reproErr < 8, `fits its points (${s.reproErr.toFixed(1)}px)`);
    const { overPx } = traceFloorHeight(s.camParams, s.dims, s.combo, s.payload.roofline, s.photoW, s.photoH);
    assert.ok(overPx < 6, `walls already under the line (${overPx.toFixed(1)}px)`);
  }
  assert.strictEqual(traceFloorHeight(null, {}, "ABC", null, 1, 1), null);
  console.log("under the line: 5d4f7c79 lowered to the line; d1ad538b straight, at tape size, 7px");
  process.exit(0);
})();
