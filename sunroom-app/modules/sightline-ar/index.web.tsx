// The web build has no ARKit: the app keeps the manual camera screen.
import { forwardRef } from "react";
import type { SightlineArHandle, SightlineArViewProps } from "./index";

export type { ArAim, ArError, ArPhoto, ArStatus, SightlineArHandle, SightlineArViewProps } from "./index";

// EXPO_PUBLIC_FAKE_AR=1 is for layout screenshots only: it shows the camera
// screen's "Measure with AR" button in a browser. Never set in a real build.
export const isArSupported = () => process.env.EXPO_PUBLIC_FAKE_AR === "1";
export const hasLidar = () => false;
export const SightlineArView = forwardRef<SightlineArHandle, SightlineArViewProps>(function SightlineArView() {
  return null;
});
