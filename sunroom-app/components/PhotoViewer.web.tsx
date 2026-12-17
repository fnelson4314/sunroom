import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, View } from "react-native";
import Icon from "@/components/ui/Icon";
import { WATCH_ALLOW } from "@/services/watchMode";
import { styles } from "./photoViewerStyles";

type T = { s: number; x: number; y: number };
const MAX = 6;

/**
 * Full-screen photo, zoom on the web: two-finger pinch, the mouse wheel, a
 * double click or tap (2.5x there, back to fit), and a drag to move around.
 * Its own transform, not the browser's page zoom, which would leave the whole
 * app zoomed after closing.
 */
export default function PhotoViewer({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  const [t, setT] = useState<T>({ s: 1, x: 0, y: 0 });
  const box = useRef<HTMLDivElement | null>(null);
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ t: T; d: number; cx: number; cy: number } | null>(null);
  const lastTap = useRef(0);
  useEffect(() => setT({ s: 1, x: 0, y: 0 }), [uri]);

  // Zoom by k about a screen point (cx, cy), keeping that point still.
  const zoomAt = (from: T, k: number, cx: number, cy: number): T => {
    const r = box.current!.getBoundingClientRect();
    const px = cx - r.left - r.width / 2, py = cy - r.top - r.height / 2;
    const s = Math.min(MAX, Math.max(1, from.s * k));
    if (s === 1) return { s: 1, x: 0, y: 0 };
    const f = s / from.s;
    return { s, x: px - (px - from.x) * f, y: py - (py - from.y) * f };
  };
  const mid = () => {
    const [a, b] = [...ptrs.current.values()];
    return { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  };

  const down = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) start.current = { t, ...mid() };
    else if (ptrs.current.size === 1) {
      const now = Date.now();
      if (now - lastTap.current < 300) setT(t.s > 1 ? { s: 1, x: 0, y: 0 } : zoomAt(t, 2.5, e.clientX, e.clientY));
      lastTap.current = now;
      start.current = { t, d: 0, cx: e.clientX, cy: e.clientY };
    }
  };
  const move = (e: React.PointerEvent) => {
    if (!ptrs.current.has(e.pointerId) || !start.current) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s0 = start.current;
    if (ptrs.current.size === 2 && s0.d > 0) {
      const m = mid();
      const z = zoomAt(s0.t, m.d / s0.d, s0.cx, s0.cy);
      setT(z.s === 1 ? z : { ...z, x: z.x + m.cx - s0.cx, y: z.y + m.cy - s0.cy });
    } else if (ptrs.current.size === 1 && s0.t.s > 1) {
      setT({ ...s0.t, x: s0.t.x + e.clientX - s0.cx, y: s0.t.y + e.clientY - s0.cy });
    }
  };
  const up = (e: React.PointerEvent) => {
    ptrs.current.delete(e.pointerId);
    const left = [...ptrs.current.values()][0];
    start.current = left ? { t, d: 0, cx: left.x, cy: left.y } : null;
  };

  return (
    <Modal visible={!!uri} animationType="fade" onRequestClose={onClose} transparent>
      <View style={styles.stage} {...WATCH_ALLOW}>
        <div
          ref={box}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onWheel={(e) => setT((p) => zoomAt(p, Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY))}
          style={{ position: "absolute", inset: 0, overflow: "hidden", touchAction: "none", cursor: t.s > 1 ? "grab" : "zoom-in" }}
        >
          {uri ? (
            <img
              src={uri}
              alt=""
              draggable={false}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "contain",
                transform: `translate(${t.x}px, ${t.y}px) scale(${t.s})`,
                transformOrigin: "center",
                userSelect: "none",
              }}
            />
          ) : null}
        </div>
        <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close" hitSlop={12}>
          <Icon name="x" size={24} color="#fff" />
        </Pressable>
      </View>
    </Modal>
  );
}
