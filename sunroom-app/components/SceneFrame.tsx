// NATIVE: the 3D viewer's page in a WebView (the web twin is SceneFrame.web.tsx,
// an iframe). A platform file so react-native-webview never reaches the web
// bundle. In a WebView the page is the top frame, so scene.html's
// `parent.postMessage` lands on its own window: the injected listener forwards
// "ready" to the app, and commands go in the same way the iframe's do.
import { forwardRef, useImperativeHandle, useRef } from "react";
import { WebView } from "react-native-webview";

export type SceneFrameHandle = { post: (msg: unknown) => void };

const FORWARD_READY = `
window.addEventListener("message", function (e) {
  if (e.data && e.data.sunroom === "ready" && window.ReactNativeWebView)
    window.ReactNativeWebView.postMessage("ready");
});
true;`;

// scene.html has no viewport tag (the renderer sizes its page to the photo).
// Without one a WKWebView lays the page out 980 wide and shrinks it to fit,
// while the viewer sizes its canvas to window.innerWidth, the phone's real
// width: the 3D view drew in the top-left corner, about 40% of the screen,
// and the rest stayed black (user's iPhone, 2026-12-11). An iframe on the web
// takes its parent's scale, so this was never seen there.
const VIEWPORT =
  '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">';
export function withViewport(doc: string): string {
  if (/<meta[^>]+name=["']viewport["']/i.test(doc)) return doc;
  return /<head[^>]*>/i.test(doc)
    ? doc.replace(/<head[^>]*>/i, (h) => h + VIEWPORT)
    : VIEWPORT + doc;
}

const SceneFrame = forwardRef<SceneFrameHandle, { doc: string; onReady: () => void }>(
  function SceneFrame({ doc, onReady }, ref) {
    const view = useRef<WebView>(null);
    useImperativeHandle(ref, () => ({
      post: (msg) =>
        view.current?.injectJavaScript(`window.postMessage(${JSON.stringify(msg)}, "*"); true;`),
    }));
    return (
      <WebView
        ref={view}
        // cdnjs (three r128 fallback) needs a real origin; the page itself is ours.
        source={{ html: withViewport(doc), baseUrl: "https://sunroom-henna.vercel.app/" }}
        originWhitelist={["*"]}
        injectedJavaScriptBeforeContentLoaded={FORWARD_READY}
        onMessage={(e) => e.nativeEvent.data === "ready" && onReady()}
        // The viewer owns its own drag and pinch.
        scrollEnabled={false}
        bounces={false}
        style={{ flex: 1, backgroundColor: "transparent" }}
      />
    );
  },
);

export default SceneFrame;
