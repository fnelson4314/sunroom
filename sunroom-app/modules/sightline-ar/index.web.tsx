// The web build has no ARKit: the app keeps the manual camera screen.
import { forwardRef } from "react";
import type { SightlineArHandle, SightlineArViewProps } from "./index";

export type { ArAim, ArError, ArPhoto, ArStatus, SightlineArHandle, SightlineArViewProps } from "./index";

export const isArSupported = () => false;
export const hasLidar = () => false;
export const SightlineArView = forwardRef<SightlineArHandle, SightlineArViewProps>(function SightlineArView() {
  return null;
});
