import { Colors } from "@/constants/Colors";
import { useEffect, useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";

/**
 * The house photo with the plotted points on it, numbered in tap order. The
 * manager's watch view uses it while the rep is still plotting. Points are in
 * 0-1 PHOTO space (the camera's own normalization), so they sit on the image
 * whatever size it is drawn at.
 */
export default function PointsPhoto({ uri, points }: { uri: string; points: number[][] }) {
  const [ratio, setRatio] = useState(4 / 3);
  useEffect(() => {
    let alive = true;
    Image.getSize(uri, (w, h) => alive && w && h && setRatio(w / h), () => {});
    return () => {
      alive = false;
    };
  }, [uri]);
  return (
    <View style={[styles.box, { aspectRatio: ratio }]}>
      <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      {points.map(([x, y], i) => (
        <View
          key={i}
          pointerEvents="none"
          style={[styles.dot, { left: `${x * 100}%`, top: `${y * 100}%` }]}
        >
          <Text style={styles.num}>{i + 1}</Text>
        </View>
      ))}
    </View>
  );
}

/** Every point in a stored capture, in tap order (camera.tsx's own mapping). */
export function pointsFromCorners(json: string | null | undefined): number[][] {
  if (!json) return [];
  try {
    const wc = JSON.parse(json) as Record<string, number[][]>;
    if (wc._6pt) return [...wc._6pt, ...(wc._roofpts ?? [])];
    return wc._5pt ?? wc.B ?? [];
  } catch {
    return [];
  }
}

const styles = StyleSheet.create({
  box: { width: "100%", borderRadius: 10, overflow: "hidden", backgroundColor: Colors.stage },
  dot: {
    position: "absolute",
    width: 22,
    height: 22,
    marginLeft: -11,
    marginTop: -11,
    borderRadius: 11,
    backgroundColor: Colors.accent,
    borderWidth: 2,
    borderColor: Colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  num: { color: Colors.white, fontSize: 11, fontWeight: "800" },
});
