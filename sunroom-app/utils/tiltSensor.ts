// Which way the tablet was tilted when the photo was taken, for Fit the Room
// (utils/fitRoom.ts upFromSensor). The web build reads the browser's
// deviceorientation (tiltSensor.web.ts). The native app has no motion module
// installed, so an in-app photo there fits its tilt from upright edges, the
// same as an upload.
export type TiltReading = { beta: number; gamma: number; screenAngle: number };

export async function readTilt(): Promise<TiltReading | null> {
  return null;
}
