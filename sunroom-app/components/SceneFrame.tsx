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
        source={{ html: doc, baseUrl: "https://sunroom-henna.vercel.app/" }}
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
