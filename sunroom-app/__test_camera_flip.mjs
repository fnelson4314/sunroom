// Runnable check for the camera flip cycle. Mirrors realCameras + nextCameraId
// in components/camera/CameraPane.tsx — if you change the rules there, change
// them here.
//   node sunroom-app/__test_camera_flip.mjs
import assert from "node:assert";

const UTILITY_CAMERA =
  /\b(ir|infrared)\b|virtual|obs|snap camera|manycam|xsplit|nvidia broadcast|droidcam|windows hello/i;

function realCameras(cams) {
  const real = cams.filter((c) => !UTILITY_CAMERA.test(c.label));
  return real.length ? real : cams;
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
