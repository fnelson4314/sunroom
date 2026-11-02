// WEB: the 3D viewer's page in a sandboxed srcDoc iframe (see SceneViewer for
// why srcDoc). The native twin is SceneFrame.tsx, a WebView.
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

export type SceneFrameHandle = { post: (msg: unknown) => void };

const FRAME_STYLE = { flex: 1, width: "100%", border: "none" };

const SceneFrame = forwardRef<SceneFrameHandle, { doc: string; onReady: () => void }>(
  function SceneFrame({ doc, onReady }, ref) {
    const frame = useRef<HTMLIFrameElement>(null);
    useImperativeHandle(ref, () => ({
      post: (msg) => {
        try {
          frame.current?.contentWindow?.postMessage(msg, "*");
        } catch {
          // A frame that has gone away is not worth an error: the buttons are
          // conveniences and the rep can close and reopen.
        }
      },
    }));
    // The frame announces itself rather than being raced with a timer.
    useEffect(() => {
      const onMessage = (e: MessageEvent) => {
        if (e?.data?.sunroom === "ready") onReady();
      };
      window.addEventListener("message", onMessage);
      return () => window.removeEventListener("message", onMessage);
    }, [onReady]);
    return (
      <iframe ref={frame} srcDoc={doc} title="3D view" sandbox="allow-scripts" style={FRAME_STYLE as any} />
    );
  },
);

export default SceneFrame;
