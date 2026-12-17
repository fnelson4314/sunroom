import { useEffect, useRef } from "react";
import { Image, Modal, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { styles } from "./photoViewerStyles";
import Icon from "@/components/ui/Icon";
import { WATCH_ALLOW } from "@/services/watchMode";

/**
 * Full-screen photo, pinch to zoom (native). iOS's own scroll-view zoom does
 * the pinch, pan and bounce; a double tap toggles 2.5x. The web twin does the
 * same with pointer events.
 */
export default function PhotoViewer({ uri, onClose }: { uri: string | null; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const scroll = useRef<ScrollView>(null);
  const zoomed = useRef(false);
  const lastTap = useRef(0);
  // React Native reuses the native scroll view under a new viewer, and a reused
  // one keeps its last zoom and scroll: the photo reopened half off screen
  // (user, 2026-12-16). Put both back to the start on every open.
  const reset = () => {
    const sc = scroll.current as any;
    sc?.scrollResponderZoomTo?.({ x: 0, y: 0, width, height, animated: false });
    sc?.scrollTo?.({ x: 0, y: 0, animated: false });
    zoomed.current = false;
  };
  useEffect(() => {
    if (!uri) return;
    reset();
    const t = setTimeout(reset, 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);
  const tap = (e: { nativeEvent: { locationX: number; locationY: number } }) => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      const { locationX: x, locationY: y } = e.nativeEvent;
      const r = zoomed.current
        ? { x: 0, y: 0, width, height }
        : { x: x - width / 5, y: y - height / 5, width: width / 2.5, height: height / 2.5 };
      (scroll.current as any)?.scrollResponderZoomTo?.({ ...r, animated: true });
      zoomed.current = !zoomed.current;
    }
    lastTap.current = now;
  };
  return (
    <Modal visible={!!uri} animationType="fade" onRequestClose={onClose} presentationStyle="fullScreen">
      <View style={styles.stage} {...WATCH_ALLOW}>
        <ScrollView
          key={uri ?? "none"}
          ref={scroll}
          zoomScale={1}
          contentOffset={{ x: 0, y: 0 }}
          onLayout={reset}
          maximumZoomScale={6}
          minimumZoomScale={1}
          centerContent
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          onScroll={(e) => {
            zoomed.current = e.nativeEvent.zoomScale > 1.01;
          }}
          scrollEventThrottle={64}
        >
          <Pressable onPress={tap}>
            {uri ? <Image source={{ uri }} style={{ width, height }} resizeMode="contain" /> : null}
          </Pressable>
        </ScrollView>
        <Pressable
          onPress={onClose}
          style={styles.close}
          accessibilityRole="button"
          accessibilityLabel="Close"
          hitSlop={12}
        >
          <Icon name="x" size={24} color="#fff" />
        </Pressable>
      </View>
    </Modal>
  );
}
