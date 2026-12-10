// The ARKit view (ios/SightlineArView.swift) and its two device checks.
//
// Only an iOS build made with EAS (or `expo run:ios`) has the native side. In
// Expo Go, on Android, or before a fresh build, the native module is missing:
// isArSupported() is then false and the app keeps the manual camera screen.
// index.web.ts stands in on the web.
import { forwardRef, useImperativeHandle, useRef, type ComponentType, type Ref } from "react";
import { Platform, type NativeSyntheticEvent, type ViewProps } from "react-native";
import { requireNativeView, requireOptionalNativeModule } from "expo";
import type { ArCameraInfo, ArShape, V3 } from "@/utils/arCapture";

type NativeModuleShape = { isSupported(): boolean; hasLidar(): boolean };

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
  rayOrigin?: V3;
  rayDirection?: V3;
  /** Every drawn point is on screen and in front of the camera. */
  inView: boolean;
  /** The device has barely moved for the last half second. */
  steady: boolean;
};

export type ArAim = { origin?: V3; direction?: V3; hit?: V3; localHit?: V3; estimated?: boolean };

/** The photo (upright, nothing drawn on it) and the camera it was taken with. */
export type ArPhoto = ArCameraInfo & { uri: string };

export type ArError = { code: string; message: string };

export type SightlineArViewProps = ViewProps & {
  /** Run the session (false pauses it: the camera light goes off). */
  active?: boolean;
  /** Draw the grid on found ground. */
  showPlanes?: boolean;
  shapes?: ArShape[];
  onStatus?: (status: ArStatus) => void;
  onError?: (error: ArError) => void;
};

export type SightlineArHandle = {
  aim(): Promise<ArAim>;
  capture(): Promise<ArPhoto>;
  /** Forget the ground and the drawn shapes and start tracking again. */
  reset(): Promise<void>;
};

type NativeProps = ViewProps & {
  active?: boolean;
  showPlanes?: boolean;
  shapes?: ArShape[];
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

export const SightlineArView = forwardRef<SightlineArHandle, SightlineArViewProps>(function SightlineArView(
  { onStatus, onError, ...rest },
  ref,
) {
  const inner = useRef<NativeViewRef>(null);
  useImperativeHandle(
    ref,
    () => ({
      aim: () => inner.current?.aim() ?? missing(),
      capture: () => inner.current?.capture() ?? missing(),
      reset: () => inner.current?.reset() ?? missing(),
    }),
    [],
  );
  const View = nativeView();
  if (!View) return null;
  return (
    <View
      ref={inner}
      {...rest}
      onStatus={onStatus ? (e) => onStatus(e.nativeEvent) : undefined}
      onError={onError ? (e) => onError(e.nativeEvent) : undefined}
    />
  );
});
