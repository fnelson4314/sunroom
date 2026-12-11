// "Match house siding?": the rep drags a circle onto the house's siding (a
// magnifier shows the spot), then picks the closest of the common siding
// colours, which is what the vinyl/hardieboard sections are drawn in. Voluntary (user,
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
import {
  SIDING_PALETTE, matchFromPixels, nearestColors, nudge, shortName,
  type Pixels, type SidingMatch,
} from "@/utils/sidingColor";
import { useEffect, useRef, useState } from "react";
import {
  Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
  type GestureResponderEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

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

// The magnifier: how much bigger, and its size on screen.
const ZOOM = 4;
const LOUPE = 120;

function Picker({ photoUri, value, onChange, onClose }: Props & { onClose: () => void }) {
  const [pixels, setPixels] = useState<Pixels | null>(null);
  const [ratio, setRatio] = useState(4 / 3);
  const [error, setError] = useState("");
  // Where the finger is while it is down; null once it lifts.
  const [aim, setAim] = useState<[number, number] | null>(null);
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

  // As big as the screen allows, leaving room for the header and the colours.
  const w = Math.max(200, Math.min(width - 32, (height - 330) * ratio));
  const h = w / ratio;

  // Where the finger is, in 0-1 photo space (clamped, so dragging off the
  // edge holds the last spot). Measured off the node on every event: onLayout
  // does not fire on a cold web load.
  const at = (e: GestureResponderEvent): [number, number] | null => {
    const node = box.current as unknown as HTMLElement | null;
    if (!node?.getBoundingClientRect) return null;
    const r = node.getBoundingClientRect();
    const c = (v: number) => Math.min(1, Math.max(0, v));
    return [
      c((e.nativeEvent.pageX - window.scrollX - r.left) / r.width),
      c((e.nativeEvent.pageY - window.scrollY - r.top) / r.height),
    ];
  };
  // Drag to aim: the circle follows the finger with a magnifier above it, and
  // lifting the finger sets the colour (user, 2026-11-03).
  const move = (e: GestureResponderEvent) => {
    const p = at(e);
    if (p) setAim(p);
  };
  const release = (e: GestureResponderEvent) => {
    const p = at(e) ?? aim;
    setAim(null);
    if (!p || !pixels) return;
    const hex = matchFromPixels(pixels, p);
    onChange({ tap: p, hex, auto: hex });
  };

  const mark = aim ?? value?.tap ?? null;
  const liveHex = aim && pixels ? matchFromPixels(pixels, aim) : null;
  const auto = value ? value.auto ?? value.hex : null;
  const near = auto ? nearestColors(auto, 4) : [];
  const drawnAs = value ? shortName(nearestColors(value.hex, 1)[0].name) : "";
  const pick = (hex: string) => value && onChange({ ...value, hex });
  // Above the finger, or below it near the top so it stays on screen.
  const lx = mark ? mark[0] * w - LOUPE / 2 : 0;
  const ly = mark ? (mark[1] * h - LOUPE - 30 < 0 ? mark[1] * h + 30 : mark[1] * h - LOUPE - 30) : 0;

  // Full screen, over the app bar: it clears the status bar and the home bar itself.
  const insets = useSafeAreaInsets();

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <ScrollView
        style={{ backgroundColor: Colors.surface }}
        contentContainerStyle={[
          styles.screen,
          {
            paddingTop: Space.md + insets.top,
            paddingBottom: Space.md + insets.bottom,
            paddingLeft: Space.md + insets.left,
            paddingRight: Space.md + insets.right,
          },
        ]}
      >
        <View style={styles.header}>
          <Text style={styles.title}>Match house siding</Text>
          <Button label="Done" size="sm" onPress={onClose} />
        </View>
        <Text style={styles.hint}>
          Drag the circle onto the house's siding, then pick the colour below that matches what you see.
        </Text>
        <View style={{ width: w, height: h }}>
          <View
            ref={box}
            onStartShouldSetResponder={() => !!pixels}
            onMoveShouldSetResponder={() => !!pixels}
            onResponderGrant={move}
            onResponderMove={move}
            onResponderRelease={release}
            onResponderTerminate={() => setAim(null)}
            style={[styles.photo, { width: w, height: h }]}
          >
            {pixels && <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} resizeMode="stretch" />}
            {mark && (
              <View
                pointerEvents="none"
                style={[styles.mark, { left: `${mark[0] * 100}%`, top: `${mark[1] * 100}%` }]}
              >
                <View style={styles.markDot} />
              </View>
            )}
          </View>
          {aim && (
            <View pointerEvents="none" style={[styles.loupe, { left: lx, top: ly }]}>
              <Image
                source={{ uri: photoUri }}
                resizeMode="stretch"
                style={{
                  position: "absolute",
                  width: w * ZOOM,
                  height: h * ZOOM,
                  left: LOUPE / 2 - aim[0] * w * ZOOM,
                  top: LOUPE / 2 - aim[1] * h * ZOOM,
                }}
              />
              <View style={styles.crossH} />
              <View style={styles.crossV} />
              {liveHex && <View style={[styles.loupeSwatch, { backgroundColor: liveHex }]} />}
            </View>
          )}
        </View>
        {!!error && <Text style={styles.error}>{error}</Text>}
        {value && (
          <>
            <View style={styles.row}>
              <View style={[styles.swatch, { backgroundColor: value.hex }]} />
              <Text style={styles.label}>Drawn as {drawnAs}</Text>
              <Button label="Lighter" variant="secondary" size="sm" onPress={() => pick(nudge(value.hex, 1.2))} />
              <Button label="Darker" variant="secondary" size="sm" onPress={() => pick(nudge(value.hex, 1 / 1.2))} />
              <Button label="Clear" variant="ghost" size="sm" onPress={() => onChange(null)} />
            </View>
            <Text style={styles.section}>Closest to your tap</Text>
            <View style={styles.chips}>
              {near.map((c) => (
                <Chip key={c.hex} hex={c.hex} name={c.name} on={c.hex === value.hex} onPress={() => pick(c.hex)} big />
              ))}
            </View>
            <Text style={styles.section}>All siding colours</Text>
            <View style={[styles.chips, { maxWidth: Math.min(width - 32, 600) }]}>
              {SIDING_PALETTE.map((c) => (
                <Chip key={c.hex} hex={c.hex} name={c.name} on={c.hex === value.hex} onPress={() => pick(c.hex)} />
              ))}
            </View>
          </>
        )}
      </ScrollView>
    </Modal>
  );
}

function Chip({ hex, name, on, onPress, big }: {
  hex: string; name: string; on: boolean; onPress: () => void; big?: boolean;
}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={name} style={[styles.chip2, big && styles.chipBig]}>
      <View style={[styles.chipColor, big && styles.chipColorBig, { backgroundColor: hex }, on && styles.chipOn]} />
      <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={2}>{shortName(name)}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flexGrow: 1, alignItems: "center", gap: Space.md, padding: Space.md, backgroundColor: Colors.surface },
  label: { fontSize: FontSize.body, fontWeight: "600", color: Colors.text.primary },
  section: { fontSize: FontSize.small, fontWeight: "700", color: Colors.text.secondary },
  chips: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: Space.sm },
  chip2: { width: 64, alignItems: "center", gap: 4 },
  chipBig: { width: 84 },
  chipColor: { width: 48, height: 40, borderRadius: Radius.sm, borderWidth: 1, borderColor: "#0003" },
  chipColorBig: { width: 72, height: 56 },
  chipOn: { borderWidth: 3, borderColor: Colors.primary },
  chipText: { fontSize: FontSize.tiny, color: Colors.text.secondary, textAlign: "center" },
  chipTextOn: { color: Colors.text.primary, fontWeight: "700" },
  loupe: {
    position: "absolute", width: LOUPE, height: LOUPE, borderRadius: LOUPE / 2, overflow: "hidden",
    borderWidth: 3, borderColor: "#ffffff", backgroundColor: Colors.border,
    boxShadow: "0 2px 10px rgba(0,0,0,0.45)",
  },
  crossH: { position: "absolute", left: LOUPE / 2 - 12, top: LOUPE / 2 - 1, width: 24, height: 2, backgroundColor: "#ffffff", boxShadow: "0 0 0 1px rgba(0,0,0,0.4)" },
  crossV: { position: "absolute", left: LOUPE / 2 - 1, top: LOUPE / 2 - 12, width: 2, height: 24, backgroundColor: "#ffffff", boxShadow: "0 0 0 1px rgba(0,0,0,0.4)" },
  loupeSwatch: {
    position: "absolute", bottom: 8, left: LOUPE / 2 - 16, width: 32, height: 16,
    borderRadius: 4, borderWidth: 1, borderColor: "#ffffff",
  },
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
    // A white ring with a dark halo reads on light siding and dark alike.
    borderWidth: 2, borderRadius: 13, borderColor: "#ffffff",
    boxShadow: "0 0 0 1px rgba(0,0,0,0.35), 0 1px 4px rgba(0,0,0,0.4), inset 0 0 0 1px rgba(0,0,0,0.25)",
    alignItems: "center", justifyContent: "center",
  },
  markDot: {
    width: 4, height: 4, borderRadius: 2, backgroundColor: "#ffffff",
    boxShadow: "0 0 0 1px rgba(0,0,0,0.35)",
  },
  chip: { width: 28, height: 28, borderRadius: Radius.sm, borderWidth: 1, borderColor: "#0003" },
  swatch: { width: 64, height: 44, borderRadius: Radius.sm, borderWidth: 1, borderColor: "#0003" },
  row: { flexDirection: "row", alignItems: "center", gap: Space.sm, flexWrap: "wrap" },
});
