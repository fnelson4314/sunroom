// The ARKit view (ios/SightlineArView.swift) and its two device checks.
//
// Only an iOS build made with EAS (or `expo run:ios`) has the native side. In
// Expo Go, on Android, or before a fresh build, the native module is missing:
// isArSupported() is then false and the app keeps the manual camera screen.
// index.web.ts stands in on the web.
import { forwardRef, useImperativeHandle, useRef, type ComponentType, type Ref } from "react";
import { Platform, type NativeSyntheticEvent, type ViewProps } from "react-native";
import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ArCameraInfo, ArMotion, ArShape, V3 } from "@/utils/arCapture";

type NativeModuleShape = {
  isSupported(): boolean;
  hasLidar(): boolean;
  /** Builds from 2026-12-11 on. */
  features?(): string[];
  hasWorldMap?(key: string): boolean;
  deleteWorldMap?(key: string): void;
};

const native = Platform.OS === "ios" ? requireOptionalNativeModule<NativeModuleShape>("SightlineAr") : null;

/** True when this build has the AR view and the device can run world tracking. */
export function isArSupported(): boolean {
  try {
    return !!native?.isSupported();
  } catch {
    return false;
  }
}

/** LiDAR finds the ground almost at once; without it the rep moves side to side first. */
export function hasLidar(): boolean {
  try {
    return !!native?.hasLidar();
  } catch {
    return false;
  }
}

/**
 * What this build's native side can do (ios/SightlineArModule.swift
 * features). Over-the-air updates bring new JS to builds made before a
 * feature, so the screens ask first:
 *   parts:    a door or window opened is drawn opened (the `motions` prop);
 *   tap:      taps are reported (onTap) and toggle() opens a unit;
 *   worldMap: the place can be saved and found again (saveWorldMap,
 *             loadWorldMap, status.map).
 *   walls:    walls are found too, and the aim reports the wall and ARKit's
 *             local ground estimate where the circle is (wallAim, estAim).
 *   pins:     pin(points) puts an ARAnchor on each point the rep set, and
 *             onPins says where ARKit has moved them as it corrects its map.
 */
export type ArFeature = "parts" | "tap" | "worldMap" | "walls" | "pins" | "mesh";

let featureList: ArFeature[] | null = null;
export function arFeatures(): ArFeature[] {
  if (featureList) return featureList;
  try {
    featureList = (native?.features?.() ?? []) as ArFeature[];
  } catch {
    featureList = [];
  }
  return featureList;
}
export const arHas = (f: ArFeature) => arFeatures().includes(f);

/** A place saved under `key` (by an earlier visit to the yard). */
export function hasArWorldMap(key: string): boolean {
  try {
    return !!key && !!native?.hasWorldMap?.(key);
  } catch {
    return false;
  }
}

export function deleteArWorldMap(key: string): void {
  try {
    if (key) native?.deleteWorldMap?.(key);
  } catch {
    // nothing to delete
  }
}

/** About eight times a second, from the native view. World metres, y up. */
export type ArStatus = {
  tracking: "normal" | "limited" | "notAvailable";
  reason?: "initializing" | "excessiveMotion" | "insufficientFeatures" | "relocalizing" | "other";
  /** Horizontal planes found. */
  planes: number;
  /** Height of the biggest horizontal plane (the ground), if any. */
  groundY?: number;
  groundArea?: number;
  position: V3;
  forward: V3;
  /** Where the centre circle meets the ground, if it does. */
  aim?: V3;
  /**
   * Where the centre circle meets the plane found right THERE (not one found
   * elsewhere, stretched to infinity), or with LiDAR the surface itself.
   * Native builds from 2026-12-10 on.
   */
  localAim?: V3;
  /** Where the centre ray meets a wall found right there (builds with "walls"). */
  wallAim?: V3;
  /** ARKit's estimate of the ground right where the circle is (builds with "walls"). */
  estAim?: V3;
  /** The LiDAR mesh where the circle is, and which way it faces (builds with "mesh"). */
  meshAim?: V3;
  meshUp?: number;
  rayOrigin?: V3;
  rayDirection?: V3;
  /** Every drawn point is on screen and in front of the camera. */
  inView: boolean;
  /** The device has barely moved for the last half second. */
  steady: boolean;
  /** How much of the place ARKit has mapped (builds with "worldMap"). */
  mapping?: "notAvailable" | "limited" | "extending" | "mapped";
  /**
   * After loadWorldMap: "searching" until ARKit recognises the place, then
   * "found" (the saved points are where they were). "none" otherwise.
   */
  map?: "none" | "searching" | "found";
};

export type ArAim = {
  origin?: V3;
  direction?: V3;
  hit?: V3;
  localHit?: V3;
  estimated?: boolean;
  /** Builds with "walls": a wall found where the circle is, and the local ground estimate. */
  wallHit?: V3;
  estHit?: V3;
  /**
   * Builds with "mesh" on a LiDAR device: where the ray meets the measured
   * mesh, and the y of that surface's normal (1 ground, 0 wall, -1 underside).
   */
  meshHit?: V3;
  meshUp?: number;
};

/** The photo (upright, nothing drawn on it) and the camera it was taken with. */
export type ArPhoto = ArCameraInfo & { uri: string };

export type ArError = { code: string; message: string };

export type SightlineArViewProps = ViewProps & {
  /** Run the session (false pauses it: the camera light goes off). */
  active?: boolean;
  /** Draw the grid on found ground. */
  showPlanes?: boolean;
  shapes?: ArShape[];
  /** What opens on a tap (utils/arCapture designParts). Builds with "parts". */
  motions?: ArMotion[];
  /** A tap on the view: the ray through the tapped spot. Builds with "tap". */
  onTap?: (ray: ArRay) => void;
  /** Where the pinned points are now (builds with "pins"), in pin() order. */
  onPins?: (points: V3[]) => void;
  onStatus?: (status: ArStatus) => void;
  onError?: (error: ArError) => void;
};

export type ArRay = { origin: V3; direction: V3 };

export type SightlineArHandle = {
  aim(): Promise<ArAim>;
  capture(): Promise<ArPhoto>;
  /** Forget the ground and the drawn shapes and start tracking again. */
  reset(): Promise<void>;
  /** Open a shut unit or shut an open one (false: on the move, or nothing to open). */
  toggle(unit: string): Promise<boolean>;
  /** Save the place mapped so far under `key`. */
  saveWorldMap(key: string): Promise<{ bytes: number; mapping: string }>;
  /** Run on the place saved under `key` (false: none saved). Then watch status.map. */
  loadWorldMap(key: string): Promise<boolean>;
  /** Anchor these points (builds with "pins"); replaces the last ones. */
  pin(points: V3[]): Promise<void>;
};

type NativeProps = ViewProps & {
  active?: boolean;
  showPlanes?: boolean;
  shapes?: ArShape[];
  motions?: ArMotion[];
  tappable?: boolean;
  onTap?: (e: NativeSyntheticEvent<ArRay>) => void;
  onPins?: (e: NativeSyntheticEvent<{ points: V3[] }>) => void;
  onStatus?: (e: NativeSyntheticEvent<ArStatus>) => void;
  onError?: (e: NativeSyntheticEvent<ArError>) => void;
};

type NativeViewRef = SightlineArHandle;

let NativeView: ComponentType<NativeProps & { ref?: Ref<NativeViewRef> }> | null = null;
function nativeView() {
  if (!NativeView && native) NativeView = requireNativeView<NativeProps>("SightlineAr") as unknown as typeof NativeView;
  return NativeView;
}

const missing = () => Promise.reject(new Error("AR isn't available in this build."));
const older = (f: ArFeature) => Promise.reject(new Error(`This build's AR can't do that yet (${f}).`));

export const SightlineArView = forwardRef<SightlineArHandle, SightlineArViewProps>(function SightlineArView(
  { onStatus, onError, onTap, onPins, motions, ...rest },
  ref,
) {
  const inner = useRef<NativeViewRef>(null);
  useImperativeHandle(
    ref,
    () => ({
      aim: () => inner.current?.aim() ?? missing(),
      capture: () => inner.current?.capture() ?? missing(),
      reset: () => inner.current?.reset() ?? missing(),
      toggle: (unit) => (arHas("tap") ? inner.current?.toggle(unit) ?? missing() : older("tap")),
      saveWorldMap: (key) => (arHas("worldMap") ? inner.current?.saveWorldMap(key) ?? missing() : older("worldMap")),
      loadWorldMap: (key) => (arHas("worldMap") ? inner.current?.loadWorldMap(key) ?? missing() : older("worldMap")),
      pin: (points) => (arHas("pins") ? inner.current?.pin(points) ?? missing() : older("pins")),
    }),
    [],
  );
  const View = nativeView();
  if (!View) return null;
  // Props an older build's view doesn't have are left off.
  const extra: Partial<NativeProps> = {};
  if (arHas("parts")) extra.motions = motions ?? [];
  if (arHas("pins") && onPins) extra.onPins = (e) => onPins(e.nativeEvent.points);
  if (arHas("tap")) {
    extra.tappable = !!onTap;
    if (onTap) extra.onTap = (e) => onTap(e.nativeEvent);
  }
  return (
    <View
      ref={inner}
      {...rest}
      {...extra}
      onStatus={onStatus ? (e) => onStatus(e.nativeEvent) : undefined}
      onError={onError ? (e) => onError(e.nativeEvent) : undefined}
    />
  );
});
