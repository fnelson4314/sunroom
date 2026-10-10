// Runnable check for the camera flip cycle. Mirrors realCameras + nextCameraId
// in components/camera/CameraPane.tsx — if you change the rules there, change
// them here.
//   node sunroom-app/tests/camera_flip.test.mjs
import assert from "node:assert";

const UTILITY_CAMERA =
  /\b(ir|infrared)\b|virtual|obs|snap camera|manycam|xsplit|nvidia broadcast|droidcam|windows hello|desk view/i;

function realCameras(cams) {
  const real = cams.filter((c) => !UTILITY_CAMERA.test(c.label));
  return real.length ? real : cams;
}

const FRONT_LABEL = /front|user|face/i;
const BACK_LABEL = /back|rear|environment/i;

function oneFrontOneBack(cams) {
  const plainest = (side) =>
    cams
      .filter((c) => side.test(c.label))
      .sort((a, b) => a.label.length - b.label.length)[0];
  const front = plainest(FRONT_LABEL);
  const back = plainest(BACK_LABEL);
  if (!front || !back) return cams;
  return [back, front];
}

function oppositeFacing(f) {
  return f === "user" ? "environment" : "user";
}

function nextCameraId(ids, activeId) {
  if (ids.length < 2) return null;
  const at = ids.indexOf(activeId ?? "");
  return ids[(at + 1) % ids.length];
}

// A laptop with one webcam has nothing to flip to (which is what hides the button).
assert.strictEqual(nextCameraId(["lid"], "lid"), null);
assert.strictEqual(nextCameraId([], null), null);

// A Surface: two cameras, and flipping twice comes back to where it started.
const surface = ["front", "rear"];
assert.strictEqual(nextCameraId(surface, "front"), "rear");
assert.strictEqual(nextCameraId(surface, "rear"), "front");

// Three cameras still cycle rather than toggling a pair.
const three = ["a", "b", "c"];
let at = "a";
for (const want of ["b", "c", "a"]) {
  at = nextCameraId(three, at);
  assert.strictEqual(at, want);
}

// The step is taken from the ACTIVE camera, not from index 0: the browser picks
// the first stream itself, so assuming we started at the top of the list would
// hand back the camera already in use and the button would look broken.
assert.strictEqual(nextCameraId(three, "b"), "c");

// An unknown active id (device unplugged mid-session) restarts at the top
// instead of throwing or returning undefined.
assert.strictEqual(nextCameraId(three, "gone"), "a");
assert.strictEqual(nextCameraId(three, null), "a");

// A Dell with OBS installed is a ONE-camera machine: the virtual camera is not
// somewhere you can point at a house, so it must not earn a flip button.
const dell = realCameras([
  { label: "Integrated Webcam", deviceId: "a" },
  { label: "OBS Virtual Camera", deviceId: "b" },
]);
assert.deepStrictEqual(dell.map((c) => c.deviceId), ["a"]);
assert.strictEqual(nextCameraId(dell.map((c) => c.deviceId), "a"), null);

// Windows Hello's infrared sensor is a real video input that returns an unusable
// frame. Same treatment.
assert.deepStrictEqual(
  realCameras([
    { label: "Surface Camera Front" },
    { label: "Surface Camera Rear" },
    { label: "Surface IR Camera" },
  ]).map((c) => c.label),
  ["Surface Camera Front", "Surface Camera Rear"],
);

// "ir" only counts as a whole word — it must not eat a camera whose name merely
// contains those letters.
assert.strictEqual(realCameras([{ label: "Logitech BRIO Air" }]).length, 1);

// Fails safe: if the filter would leave nothing, keep the unfiltered list. A
// miscategorised label must never cost someone their only preview.
const onlyVirtual = [{ label: "OBS Virtual Camera", deviceId: "b" }];
assert.deepStrictEqual(realCameras(onlyVirtual), onlyVirtual);

console.log("camera flip: ok");

// ── One front, one back ──────────────────────────────────────────────────────
// An iPhone 17 Pro Max, as Safari actually enumerates it. Cycling this list is
// what turned the flip button into a seven-position dial through lenses framed
// wrongly for a house.
const iphone = oneFrontOneBack([
  { label: "Front Camera", deviceId: "f" },
  { label: "Back Camera", deviceId: "b" },
  { label: "Back Ultra Wide Camera", deviceId: "buw" },
  { label: "Back Telephoto Camera", deviceId: "bt" },
  { label: "Back Dual Camera", deviceId: "bd" },
  { label: "Back Dual Wide Camera", deviceId: "bdw" },
  { label: "Back Triple Camera", deviceId: "b3" },
]);
assert.deepStrictEqual(iphone.map((c) => c.deviceId), ["b", "f"]);
// The plain wide lens, not a zoom or a virtual combo — it is what the phone's
// own camera app opens with, and the only one framed for a whole house.
assert.strictEqual(iphone[0].label, "Back Camera");
// And it toggles, instead of dialling.
assert.strictEqual(nextCameraId(iphone.map((c) => c.deviceId), "b"), "f");
assert.strictEqual(nextCameraId(iphone.map((c) => c.deviceId), "f"), "b");

// Desk View is a real camera, pointed at the desk rather than the house.
assert.deepStrictEqual(
  realCameras([
    { label: "Back Camera", deviceId: "b" },
    { label: "Desk View Camera", deviceId: "d" },
  ]).map((c) => c.deviceId),
  ["b"],
);

// FAILS SAFE. Desktop labels name no side, so the list is returned untouched
// and the Surface keeps reaching its rear camera through the deviceId cycle.
const surfaceCams = [
  { label: "Surface Camera Front", deviceId: "sf" },
  { label: "Integrated Webcam", deviceId: "iw" },
];
assert.deepStrictEqual(oneFrontOneBack(surfaceCams), surfaceCams);
// A one-sided device is left alone too, rather than collapsed to nothing.
const onlyBack = [{ label: "Back Camera", deviceId: "b" }];
assert.deepStrictEqual(oneFrontOneBack(onlyBack), onlyBack);

// The facingMode flip is a plain toggle: two sides, never seven.
assert.strictEqual(oppositeFacing("user"), "environment");
assert.strictEqual(oppositeFacing("environment"), "user");
assert.strictEqual(oppositeFacing(oppositeFacing("user")), "user");

console.log("OK  camera flip: one front, one back, and a two-way toggle");
