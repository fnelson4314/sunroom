// The browser's tilt sensor, read at the shutter (see tiltSensor.ts).
//
// iPad Safari (iOS 13+) gives no orientation events until the page asks, and it
// may only ask from a tap: readTilt is called first thing in the shutter's
// press handler, so requestPermission runs inside that tap. The first photo
// shows Safari's "Allow motion and orientation" prompt; after that the
// listener is already running and the reading is immediate.
//
// Android Chrome sends events without asking. Desktop browsers either send
// none or send empty ones, and the camera screen only asks for a reading when
// the REAR camera of a phone or tablet is in use, so a laptop never waits.
import type { TiltReading } from "./tiltSensor";

export type { TiltReading };

let last: { beta: number; gamma: number; at: number } | null = null;
let listening = false;

function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("deviceorientation", (e: DeviceOrientationEvent) => {
    if (e.beta == null || e.gamma == null) return;
    last = { beta: e.beta, gamma: e.gamma, at: Date.now() };
  });
}

const fresh = () => !!last && Date.now() - last.at < 1000;

function screenAngle(): number {
  const a = (window.screen as any)?.orientation?.angle ?? (window as any).orientation ?? 0;
  const n = Number(a);
  return Number.isFinite(n) ? n : 0;
}

export async function readTilt(): Promise<TiltReading | null> {
  if (typeof window === "undefined") return null;
  const DOE = (window as any).DeviceOrientationEvent;
  if (!DOE) return null;
  listen();
  if (typeof DOE.requestPermission === "function" && !fresh()) {
    try {
      // Called before any await, so it is still inside the tap.
      if ((await DOE.requestPermission()) !== "granted") return null;
    } catch {
      return null;
    }
  }
  if (!fresh()) {
    // The first reading after the listener starts: a few hundred ms at most.
    const t0 = Date.now();
    while (!fresh() && Date.now() - t0 < 600) await new Promise((r) => setTimeout(r, 40));
  }
  if (!fresh() || !last) return null;
  return { beta: last.beta, gamma: last.gamma, screenAngle: screenAngle() };
}
