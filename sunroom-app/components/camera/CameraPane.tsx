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
  /\b(ir|infrared)\b|virtual|obs|snap camera|manycam|xsplit|nvidia broadcast|droidcam|windows hello|desk view/i;

export function realCameras<T extends { label: string }>(cams: T[]): T[] {
  const real = cams.filter((c) => !UTILITY_CAMERA.test(c.label));
  return real.length ? real : cams;
}

const FRONT_LABEL = /front|user|face/i;
const BACK_LABEL = /back|rear|environment/i;

/**
 * A phone has ONE front camera and ONE back camera as far as a person is
 * concerned, but `enumerateDevices` disagrees: an iPhone 17 Pro Max reports
 * Front, Back, Back Ultra Wide, Back Telephoto, Back Dual, Back Dual Wide and
 * Back Triple. Cycling that list turned the flip button into a seven-position
 * dial through lenses nobody asked for, most of them framed wrongly for a
 * house.
 *
 * So each side collapses to its plainest entry. "Plainest" is the SHORTEST
 * label, which is the main wide lens on every device seen: "Back Camera" beats
 * "Back Ultra Wide Camera", and it is the lens the phone's own camera app opens
 * with. Ties keep enumeration order, so the choice is stable between calls.
 *
 * Label matching, like `realCameras` above, and it fails the same way: unless
 * BOTH sides are identifiable the list is returned untouched. Desktop labels
 * ("Integrated Webcam") name no side at all, and a Surface has to keep reaching
 * its rear camera through the deviceId cycle.
 */
export function oneFrontOneBack<T extends { label: string }>(cams: T[]): T[] {
  const plainest = (side: RegExp) =>
    cams
      .filter((c) => side.test(c.label))
      .sort((a, b) => a.label.length - b.label.length)[0];
  const front = plainest(FRONT_LABEL);
  const back = plainest(BACK_LABEL);
  if (!front || !back) return cams;
  return [back, front];
}

export function oppositeFacing(f: "user" | "environment") {
  return f === "user" ? "environment" : "user";
}

/**
 * The next camera to move to, stepping from the one actually in use rather than
 * from an index we assumed — the first stream is whichever camera the browser
 * chose, which is not necessarily the first in the list. `null` means there is
 * nothing to flip to, which is how a single-webcam laptop ends up with no
 * button. Mirrored by `tests/camera_flip.test.mjs`.
 */
export function nextCameraId(ids: string[], activeId: string | null): string | null {
  if (ids.length < 2) return null;
  const at = ids.indexOf(activeId ?? "");
  return ids[(at + 1) % ids.length];
}

export type CameraPaneHandle = {
  takePictureAsync: () => Promise<{ uri: string } | null>;
  flip: () => void;
  /**
   * Which side the open camera faces, or null when the browser does not say
   * (desktop). Fit the Room reads the tablet's tilt sensor only for the REAR
   * camera: the sensor's axes are the device's, and only the rear lens looks
   * out of its back.
   */
  facing: () => "user" | "environment" | null;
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

/** null = let the browser choose (first open). */
type Target = { facing: "user" | "environment" } | { deviceId: string } | null;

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
  // What the OPEN stream reports as its side, or null when the browser does not
  // say. Desktop never says (that is the whole reason the deviceId cycle
  // exists); phones and tablets do, and there it is a better selector than any
  // deviceId, because the browser then hands back that side's DEFAULT lens.
  const activeFacingRef = useRef<"user" | "environment" | null>(null);
  // One target, so a flip cannot leave a stale deviceId set beside a facing.
  const [target, setTarget] = useState<Target>(null);
  const lastGoodRef = useRef<Target>(null);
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
          video:
            target && "facing" in target
              ? { facingMode: { exact: target.facing } }
              : target && "deviceId" in target
                ? { deviceId: { exact: target.deviceId } }
                : { facingMode: { ideal: "environment" } },
        });
        if (dead) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;

        lastGoodRef.current = target;
        const settings = stream.getVideoTracks()[0]?.getSettings() ?? {};
        activeIdRef.current = settings.deviceId ?? null;
        const facing = settings.facingMode;
        activeFacingRef.current =
          facing === "user" || facing === "environment" ? facing : null;
        setMirror(facing === "user");

        // deviceIds are withheld until a camera has been granted, so the list is
        // only usable after the stream is open.
        const cams = oneFrontOneBack(
          realCameras(
            (await navigator.mediaDevices.enumerateDevices()).filter(
              (d) => d.kind === "videoinput",
            ),
          ),
        );
        if (dead) return;
        camsRef.current = cams;
        // A device that reports a side has the other one too, and flipping goes
        // through facingMode rather than this list — so the button is drawn on
        // the fact of a reported side, not on a device count that counts lenses.
        onCameraCount?.(activeFacingRef.current ? 2 : cams.length);
      } catch (e) {
        console.warn("CameraPane: could not open a camera:", e);
        // A flip to a side this device does not have (OverconstrainedError)
        // must not leave a dead preview: go back to what was working. Comparing
        // identity stops the revert retrying itself for ever.
        if (target && lastGoodRef.current !== target) setTarget(lastGoodRef.current);
      }
    })();
    return () => {
      dead = true;
    };
  }, [target, onCameraCount]);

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
    // Phones and tablets: ask for the other SIDE and let the browser pick that
    // side's default lens. Stepping deviceIds here is what produced the
    // seven-position dial on an iPhone, and it also breaks when the opening
    // stream lands on a combined device (Back Dual Wide) that is not in the
    // collapsed list — indexOf misses and the step goes nowhere.
    const facing = activeFacingRef.current;
    if (facing) {
      setTarget({ facing: oppositeFacing(facing) });
      return;
    }
    // Desktop reports no side. Cycle deviceIds, which is the only selector
    // Chrome and Edge honour and the only way a Surface reaches its rear camera.
    const next = nextCameraId(
      camsRef.current.map((c) => c.deviceId),
      activeIdRef.current,
    );
    if (next) setTarget({ deviceId: next });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      flip,
      facing: () =>
        isWeb ? activeFacingRef.current : facing === "back" ? "environment" : "user",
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
    [flip, facing],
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
