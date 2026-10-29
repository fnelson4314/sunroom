import Button from "@/components/ui/Button";
import { Colors } from "@/constants/Colors";
import { FontSize } from "@/constants/Typography";
import { Space } from "@/constants/Theme";
import { type SceneConfig } from "@/services/api";
import { sceneFor, viewerPage, viewerThree } from "@/services/previewWarm";
import { reportError } from "@/services/observability";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";

/**
 * Rotate the configured structure in 3D, full screen.
 *
 * The composite shows the sunroom from exactly one place — wherever the rep was
 * standing — so the third wall and the inside of the room can never appear in
 * it. This draws the SAME structure live: same solve, same wall specs, same
 * build functions, in the same scene.html the renderer composites through. It
 * is not a second model of the sunroom and must never become one.
 *
 * Two fetches, both cheap and both authenticated:
 *   - the scene    (POST /generate/scene) — geometry and the solved camera, a
 *                  few KB, no Chrome and no credits.
 *   - the page     (GET /generate/scene.html) — relayed from the renderer, so
 *                  the renderer itself stays off the public network.
 *
 * The page goes into a sandboxed iframe by `srcDoc` rather than `src`, because
 * an iframe carries no Authorization header and the alternative was a public
 * static route. The scene is then handed over by postMessage, which also sizes
 * out of the URL-length question entirely.
 *
 * WEB ONLY, deliberately. Reps use the web app; a native build would need
 * react-native-webview, and adding a dependency for a surface nobody is on is
 * the wrong order to do this in.
 */
export default function SceneViewer({
  visible,
  config,
  onClose,
}: {
  visible: boolean;
  config: SceneConfig | null;
  onClose: () => void;
}) {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const frame = useRef<any>(null);
  const scene = useRef<any>(null);

  useEffect(() => {
    if (!visible || !config) return;
    let cancelled = false;
    setError(null);
    setReady(false);
    setHtml(null);
    scene.current = null;
    (async () => {
      try {
        // Both at once: they are independent, and the page is the slower of
        // the two on a cold relay.
        // All three come out of the warm caches the configurator fills while
        // the rep works (services/previewWarm), so a design that sat still
        // for a moment opens with nothing left to fetch.
        const [page, payload, three] = await Promise.all([
          viewerPage(),
          sceneFor(config),
          viewerThree(),
        ]);
        if (cancelled) return;
        scene.current = payload;
        setHtml(withViewerThree(page, three));
      } catch (e: any) {
        if (cancelled) return;
        reportError(e, "SceneViewer");
        setError(
          e?.userMessage ||
            "The 3D view could not be loaded. Your design is unaffected.",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, config]);

  // The scene goes in by postMessage once the frame's own script is up. The
  // frame announces itself rather than being raced with a timer — a slow
  // device would otherwise get an empty viewer with nothing to retry.
  useEffect(() => {
    if (Platform.OS !== "web" || !visible) return;
    const onMessage = (e: MessageEvent) => {
      if (e?.data?.sunroom === "ready") setReady(true);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [visible]);

  const post = (msg: any) => {
    try {
      frame.current?.contentWindow?.postMessage(msg, "*");
    } catch {
      // A frame that has gone away is not worth an error: the buttons are
      // conveniences and the rep can close and reopen.
    }
  };

  // srcDoc, with the scene injected as a config param the page already knows
  // how to read — the same base64 query string the renderer uses, so there is
  // no second way into scene.html to keep working.
  const doc =
    html && scene.current
      ? html.replace(
          "</head>",
          `<script>window.__sceneConfig=${JSON.stringify(
            b64(JSON.stringify(scene.current)),
          )}</script></head>`,
        )
      : null;

  if (Platform.OS !== "web") return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        {doc ? (
          <iframe
            ref={frame}
            srcDoc={doc}
            title="3D view"
            sandbox="allow-scripts"
            style={FRAME_STYLE as any}
          />
        ) : (
          <View style={styles.centre}>
            {error ? (
              <Text style={styles.error}>{error}</Text>
            ) : (
              <>
                <ActivityIndicator color={Colors.primary} />
                <Text style={styles.loading}>Building the 3D view…</Text>
              </>
            )}
          </View>
        )}

        <View style={styles.bar}>
          <Text style={styles.hint}>
            {ready
              ? "Drag to rotate · pinch to zoom · tap a window or door to see which way it slides"
              : " "}
          </Text>
          <View style={styles.actions}>
            {/* NO "Inside" button (user, 2026-09-22: "it's not needed"). The
                drag already takes the customer round and into the room, and it
                was a third control on a bar the rep reads mid-sentence.
                scene.html still answers {sunroom:"inside"}, so this is one
                Button away if it is ever wanted back. */}
            <Button
              label="Reset view"
              variant="secondary"
              onPress={() => post({ sunroom: "reset" })}
              disabled={!ready}
            />
            <Button label="Done" onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

// THE VIEWER RUNS three.js r186, THE COMPOSITE r128 (2026-10-20). scene.html
// loads r128 from cdnjs, and the AI pipeline is tuned on exactly that. For the
// viewer only, the tag is swapped for public/viewer/three-viewer.js (r186 +
// postprocessing + N8AO ambient occlusion, built by
// scripts/build-viewer-three.mjs), inlined because the frame is a null-origin
// srcDoc. A failed fetch keeps r128: the same viewer, without the AO.
const R128_TAG =
  '<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>';
// Can this device run the r186 viewer? It needs WebGL2, and its AO pipeline
// renders into HALF-FLOAT targets, which need EXT_color_buffer_(half_)float.
// Without them nothing errors: the framebuffer is just incomplete, the canvas
// stays transparent and the rep sees only the CSS sky (a Surface, user
// 2026-10-21; reproduced by hiding those extensions). Such a device keeps r128.
let fxOk: boolean | null = null;
export function canRunViewerFx(): boolean {
  if (fxOk !== null) return fxOk;
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    fxOk =
      !!gl &&
      !!(
        gl.getExtension("EXT_color_buffer_float") ||
        gl.getExtension("EXT_color_buffer_half_float")
      );
    (gl?.getExtension("WEBGL_lose_context") as any)?.loseContext();
  } catch {
    fxOk = false;
  }
  return fxOk;
}
export function withViewerThree(
  page: string,
  three: string | null,
  fx = canRunViewerFx(),
): string {
  // Only a scene.html that knows about the bundle (it reads VIEWER_FX) may get
  // it: an older renderer would run r186 without its compatibility code.
  if (!fx || !three || !page.includes(R128_TAG) || !page.includes("VIEWER_FX"))
    return page;
  // A literal "</script" inside the bundle would end the tag early.
  const body = three.replace(/<\/script/gi, "<\\/script");
  return page.replace(R128_TAG, () => `<script>${body}</script>`);
}

// btoa chokes on anything outside latin-1, and wall names and notes are free
// text. Encode to UTF-8 bytes first, exactly as the renderer's own atob side
// expects.
function b64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const FRAME_STYLE = { flex: 1, width: "100%", border: "none" };

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },
  // A raw <iframe> is not a react-native View, so its style is plain CSS and
  // StyleSheet.create would reject `border`. Kept as an object for that reason.

  centre: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: Space.sm,
  },
  loading: { fontSize: FontSize.body, color: Colors.text.secondary },
  error: {
    fontSize: FontSize.body,
    color: Colors.text.secondary,
    textAlign: "center",
    paddingHorizontal: Space.xl,
  },
  bar: {
    padding: Space.md,
    gap: Space.sm,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  hint: {
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
    textAlign: "center",
    minHeight: 18,
  },
  actions: {
    flexDirection: "row",
    gap: Space.sm,
    justifyContent: "center",
    flexWrap: "wrap",
  },
});
