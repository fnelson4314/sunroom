// The web build has no ARKit: the app keeps the manual camera screen.
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { ArFeature, ArStatus, SightlineArHandle, SightlineArViewProps } from "./index";
import type { V3 } from "@/utils/arCapture";

export type { ArAim, ArError, ArFeature, ArPhoto, ArRay, ArStatus, SightlineArHandle, SightlineArViewProps } from "./index";

// EXPO_PUBLIC_FAKE_AR=1 is for layout screenshots and walking the AR steps in
// a browser only. Never set in a real build. It stands in a camera 1.5 m up,
// 8 m out in the yard, on found ground at y = 0, aimed wherever a test puts
// `window.__fakeAim` (a ground point, metres; the house runs along z = 0).
const FAKE = process.env.EXPO_PUBLIC_FAKE_AR === "1";
export const isArSupported = () => FAKE;
export const hasLidar = () => false;
export const arFeatures = (): ArFeature[] => (FAKE ? ["parts", "tap", "worldMap"] : []);
export const arHas = (f: ArFeature) => arFeatures().includes(f);
// Saved places: the key alone, in this tab's storage, so a resume can be
// walked in a browser. A "found" comes 1.5 s after a load.
const MAPS = "sightline.fakeArMaps";
const savedMaps = (): string[] => {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(MAPS) ?? "[]");
  } catch {
    return [];
  }
};
export const hasArWorldMap = (key: string) => FAKE && savedMaps().includes(key);
export const deleteArWorldMap = (key: string) => {
  if (FAKE) globalThis.localStorage?.setItem(MAPS, JSON.stringify(savedMaps().filter((k) => k !== key)));
};

const EYE: V3 = [2, 1.5, 8];
const aimNow = (): V3 => ((globalThis as any).__fakeAim as V3) ?? [2, 0, 3];
const ray = (p: V3) => {
  const d: V3 = [p[0] - EYE[0], p[1] - EYE[1], p[2] - EYE[2]];
  const n = Math.hypot(...d);
  return { origin: EYE, direction: [d[0] / n, d[1] / n, d[2] / n] as V3 };
};

export const SightlineArView = forwardRef<SightlineArHandle, SightlineArViewProps>(function SightlineArView(
  { active, onStatus },
  ref,
) {
  const map = useRef<{ state: "none" | "searching" | "found"; at: number }>({ state: "none", at: 0 });
  useImperativeHandle(
    ref,
    () => ({
      aim: async () => ({ ...ray(aimNow()), hit: aimNow() }),
      capture: () => Promise.reject(new Error("No camera in a browser.")),
      reset: async () => {
        map.current = { state: "none", at: 0 };
      },
      toggle: async () => true,
      saveWorldMap: async (key: string) => {
        if (!savedMaps().includes(key)) globalThis.localStorage?.setItem(MAPS, JSON.stringify([...savedMaps(), key]));
        return { bytes: 1, mapping: "mapped" };
      },
      loadWorldMap: async (key: string) => {
        if (!hasArWorldMap(key)) return false;
        map.current = { state: "searching", at: Date.now() };
        return true;
      },
      pin: async () => {},
    }),
    [],
  );
  useEffect(() => {
    if (!FAKE || !active || !onStatus) return;
    const t = setInterval(() => {
      const p = aimNow();
      const r = ray(p);
      const s: ArStatus = {
        tracking: "normal",
        planes: 1,
        groundY: 0,
        groundArea: 40,
        position: EYE,
        forward: r.direction,
        aim: p,
        rayOrigin: r.origin,
        rayDirection: r.direction,
        inView: true,
        steady: true,
        mapping: "mapped",
        map: map.current.state === "searching" && Date.now() - map.current.at > 1500 ? "found" : map.current.state,
      };
      if (s.map === "found") map.current.state = "found";
      onStatus(s);
    }, 150);
    return () => clearInterval(t);
  }, [active, onStatus]);
  return null;
});
