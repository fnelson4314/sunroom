import { CameraView } from "expo-camera";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

/**
 * The camera preview, with a working flip button on every platform.
 *
 * `CameraView`'s `facing` prop does NOT switch cameras on a Windows tablet, and
 * that is the machine reps actually use in a driveway. On web expo-camera only
 * ever asks for `facingMode: { ideal: "environment" }` (a soft hint), and
 * desktop Chrome/Edge do not report `facingMode` for built-in cameras — so the
 * hint matches nothing, you always get whichever camera the OS lists first, and
 * toggling `facing` is a no-op (`compareStreams` sees the same deviceId and
 * bails). A Surface has a rear camera and no way to reach it.
 *
 * So web drives `getUserMedia` by **deviceId** and cycles the list, which is the
 * only selector desktop browsers actually honour. Native keeps `CameraView` and
 * the `facing` prop, which is correct there and will be correct on an iPad.
 *
 * The button hides itself when there is only one camera — a laptop with just a
 * lid webcam shows no control rather than a dead one.
 *
 * The CAPTURE is never mirrored, on either path. The front-camera preview is,
 * because a selfie view that does not track your hand is disorienting, but the
 * photo is of a house and has to be geometrically true: the perspective points
 * are tapped on it and the render is composited back onto it. (expo-camera's web
 * preview mirrors on desktop unconditionally, since it assumes an unreported
 * facingMode means "front" — that is why the Surface preview looks backwards
 * today while the saved photo does not.)
 */

/**
 * Cameras a person cannot actually take a photo of a house with.
 *
 * `enumerateDevices` reports every video input the OS knows about, and on a
 * Windows laptop that routinely means more than the lens: OBS and its kind
 * register a virtual camera, and most machines with Windows Hello expose the
 * infrared sensor as a second input that returns a black or greyscale frame.
 * Counting those gives a flip button on a one-camera laptop that flips you to
 * something useless — which is exactly what a real Dell did.
 *
 * Matching on the label is a heuristic and always will be; there is no API flag
 * for "this is a real camera", and `facingMode` is empty for every device on
 * desktop. So it fails SAFE: if the filter would leave nothing, the unfiltered
 * list is used, because a working camera that gets miscategorised must never
 * cost someone their preview.
 */
const UTILITY_CAMERA =
  /\b(ir|infrared)\b|virtual|obs|snap camera|manycam|xsplit|nvidia broadcast|droidcam|windows hello/i;

export function realCameras<T extends { label: string }>(cams: T[]): T[] {
  const real = cams.filter((c) => !UTILITY_CAMERA.test(c.label));
  return real.length ? real : cams;
}

/**
 * The next camera to move to, stepping from the one actually in use rather than
 * from an index we assumed — the first stream is whichever camera the browser
 * chose, which is not necessarily the first in the list. `null` means there is
 * nothing to flip to, which is how a single-webcam laptop ends up with no
 * button. Mirrored by `__test_camera_flip.mjs`.
 */
export function nextCameraId(ids: string[], activeId: string | null): string | null {
  if (ids.length < 2) return null;
  const at = ids.indexOf(activeId ?? "");
  return ids[(at + 1) % ids.length];
}

export type CameraPaneHandle = {
  takePictureAsync: () => Promise<{ uri: string } | null>;
  flip: () => void;
};

type Props = {
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  /**
   * How many cameras this device has. The screen owns the flip button so it can
   * sit in the capture row with the shutter, and it needs the count to know
   * whether to draw one at all — a single-webcam laptop gets no control rather
   * than a dead one. Fires once the list is known, which on web is only after a
   * camera has been granted (deviceIds are withheld until then).
   */
  onCameraCount?: (n: number) => void;
};

const isWeb = Platform.OS === "web";

const CameraPane = forwardRef<CameraPaneHandle, Props>((props, ref) => {
  const { style, children, onCameraCount } = props;
  // Native
  const camRef = useRef<CameraView>(null);
  const [facing, setFacing] = useState<"back" | "front">("back");

  // Web
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const camsRef = useRef<MediaDeviceInfo[]>([]);
  const activeIdRef = useRef<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [mirror, setMirror] = useState(false);

  useEffect(() => {
    if (!isWeb) return;
    let dead = false;
    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          // No target yet: let the browser pick, and ask for the rear camera in
          // case this is a phone or an iPad, where the hint IS honoured.
          video: targetId
            ? { deviceId: { exact: targetId } }
            : { facingMode: { ideal: "environment" } },
        });
        if (dead) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;

        const settings = stream.getVideoTracks()[0]?.getSettings() ?? {};
        activeIdRef.current = settings.deviceId ?? null;
        setMirror(settings.facingMode === "user");

        // deviceIds are withheld until a camera has been granted, so the list is
        // only usable after the stream is open.
        const cams = realCameras(
          (await navigator.mediaDevices.enumerateDevices()).filter(
            (d) => d.kind === "videoinput",
          ),
        );
        if (dead) return;
        camsRef.current = cams;
        onCameraCount?.(cams.length);
      } catch (e) {
        console.warn("CameraPane: could not open a camera:", e);
      }
    })();
    return () => {
      dead = true;
    };
  }, [targetId, onCameraCount]);

  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  // Native has no list to enumerate: every phone and tablet this ships to has a
  // front and a rear camera, and `facing` is guaranteed to reach both.
  useEffect(() => {
    if (!isWeb) onCameraCount?.(2);
  }, [onCameraCount]);

  const flip = useCallback(() => {
    if (!isWeb) {
      setFacing((f) => (f === "back" ? "front" : "back"));
      return;
    }
    const next = nextCameraId(
      camsRef.current.map((c) => c.deviceId),
      activeIdRef.current,
    );
    if (next) setTargetId(next);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      flip,
      takePictureAsync: async () => {
        if (!isWeb) {
          const photo = await camRef.current?.takePictureAsync({
            quality: 0.9,
            base64: false,
          });
          return photo ? { uri: photo.uri } : null;
        }
        const v = videoRef.current;
        if (!v?.videoWidth) return null;
        const canvas = document.createElement("canvas");
        canvas.width = v.videoWidth;
        canvas.height = v.videoHeight;
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) return null;
        ctx.drawImage(v, 0, 0);
        // A data: URI, the same shape expo-camera's web build returns, so
        // everything downstream (photoSize, upload, offline copy) is unchanged.
        return { uri: canvas.toDataURL("image/jpeg", 0.9) };
      },
    }),
    [flip],
  );

  if (!isWeb) {
    return (
      <CameraView ref={camRef} style={style} facing={facing}>
        {children}
      </CameraView>
    );
  }

  return (
    <View style={style}>
      {/* A DOM element, reached without react-native-web's createElement so this
          file stays importable on native. Only ever rendered under isWeb. */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: mirror ? "scaleX(-1)" : undefined,
        }}
      />
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        {children}
      </View>
    </View>
  );
});

CameraPane.displayName = "CameraPane";
export default CameraPane;
