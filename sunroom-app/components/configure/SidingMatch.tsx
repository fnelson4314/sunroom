// "Match house siding?": the rep taps the house's siding once and the
// vinyl/hardieboard sections are drawn in that colour. Voluntary (user,
// 2026-10-27): a button under the wall drawing opens the photo full screen,
// so the tap lands where it is aimed. No brick option: on a brick or stone
// house the rep simply does not press it. BEING TESTED, NOT LIVE: only shown
// when EXPO_PUBLIC_SIDING_MATCH=1 (utils/sidingColor.ts, CLAUDE.md "SIDING
// MATCH").
//
// Web only: it reads the photo's pixels through a canvas.
import Button from "@/components/ui/Button";
import { Colors } from "@/constants/Colors";
import { Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { matchFromPixels, type Pixels, type SidingMatch } from "@/utils/sidingColor";
import { useEffect, useRef, useState } from "react";
import {
  Image, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions,
} from "react-native";

type Props = {
  photoUri: string;
  value: SidingMatch | null;
  onChange: (m: SidingMatch | null) => void;
};

export default function SidingMatch({ photoUri, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  if (Platform.OS !== "web" || !photoUri) return null;
  return (
    <View style={styles.row}>
      {value && <View style={[styles.chip, { backgroundColor: value.hex }]} />}
      <Button
        label={value ? "Siding matched to the house" : "Match house siding?"}
        icon="droplet"
        variant="secondary"
        size="sm"
        onPress={() => setOpen(true)}
      />
      {value && <Button label="Clear" variant="ghost" size="sm" onPress={() => onChange(null)} />}
      {open && (
        <Picker photoUri={photoUri} value={value} onChange={onChange} onClose={() => setOpen(false)} />
      )}
    </View>
  );
}

function Picker({ photoUri, value, onChange, onClose }: Props & { onClose: () => void }) {
  const [pixels, setPixels] = useState<Pixels | null>(null);
  const [ratio, setRatio] = useState(4 / 3);
  const [error, setError] = useState("");
  const box = useRef<View>(null);
  const { width, height } = useWindowDimensions();

  // Read the photo once, at the 900px the colour rules were measured at.
  useEffect(() => {
    let live = true;
    const im = new window.Image();
    im.crossOrigin = "anonymous";
    im.onload = () => {
      const k = Math.min(1, 900 / Math.max(im.width, im.height));
      const c = document.createElement("canvas");
      c.width = Math.round(im.width * k);
      c.height = Math.round(im.height * k);
      const ctx = c.getContext("2d");
      if (!ctx || !live) return;
      ctx.drawImage(im, 0, 0, c.width, c.height);
      try {
        setPixels(ctx.getImageData(0, 0, c.width, c.height));
        setRatio(c.width / c.height);
      } catch {
        setError("This photo can't be read here. Retake it, or try again with signal.");
      }
    };
    im.onerror = () => live && setError("Couldn't load the photo.");
    im.src = photoUri;
    return () => {
      live = false;
    };
  }, [photoUri]);

  // As big as the screen allows, leaving room for the header and the swatch.
  const w = Math.min(width - 32, (height - 200) * ratio);

  // Where the finger landed, in 0-1 photo space. Measured off the node at the
  // moment of the press: onLayout does not fire on a cold web load.
  const onTap = (e: { nativeEvent: { pageX: number; pageY: number } }) => {
    const node = box.current as unknown as HTMLElement | null;
    if (!node?.getBoundingClientRect || !pixels) return;
    const r = node.getBoundingClientRect();
    const x = (e.nativeEvent.pageX - window.scrollX - r.left) / r.width;
    const y = (e.nativeEvent.pageY - window.scrollY - r.top) / r.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    onChange({ tap: [x, y], hex: matchFromPixels(pixels, [x, y]) });
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={styles.screen}>
        <View style={styles.header}>
          <Text style={styles.title}>Match house siding</Text>
          <Button label="Done" size="sm" onPress={onClose} />
        </View>
        <Text style={styles.hint}>
          Tap a sunlit patch of the house's siding. The siding on the sunroom is drawn in that colour.
        </Text>
        <Pressable
          ref={box}
          onPress={onTap}
          disabled={!pixels}
          style={[styles.photo, { width: w, aspectRatio: ratio }]}
        >
          <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} resizeMode="stretch" />
          {value && (
            <View
              pointerEvents="none"
              style={[styles.mark, { left: `${value.tap[0] * 100}%`, top: `${value.tap[1] * 100}%` }]}
            />
          )}
        </Pressable>
        {!!error && <Text style={styles.error}>{error}</Text>}
        {value && (
          <View style={styles.row}>
            <View style={[styles.swatch, { backgroundColor: value.hex }]} />
            <Text style={styles.hint}>Not right? Tap a sunnier spot.</Text>
            <Button label="Clear" variant="ghost" size="sm" onPress={() => onChange(null)} />
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: "center", gap: Space.md, padding: Space.md, backgroundColor: Colors.surface },
  header: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: FontSize.heading, fontWeight: "700", color: Colors.text.primary },
  hint: { fontSize: FontSize.small, color: Colors.text.secondary },
  error: { fontSize: FontSize.small, color: Colors.accent },
  photo: {
    borderRadius: Radius.sm,
    overflow: "hidden",
    backgroundColor: Colors.border,
    // A held press over an image is "save image" on iOS.
    userSelect: "none",
  },
  mark: {
    position: "absolute", width: 26, height: 26, marginLeft: -13, marginTop: -13,
    borderWidth: 3, borderRadius: 13, borderColor: "#ff00c8", backgroundColor: "#ffffff55",
  },
  chip: { width: 28, height: 28, borderRadius: Radius.sm, borderWidth: 1, borderColor: "#0003" },
  swatch: { width: 64, height: 44, borderRadius: Radius.sm, borderWidth: 1, borderColor: "#0003" },
  row: { flexDirection: "row", alignItems: "center", gap: Space.sm, flexWrap: "wrap" },
});
