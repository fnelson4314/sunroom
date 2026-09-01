import { Colors } from "@/constants/Colors";
import { FontSize } from "@/constants/Typography";
import { useRef, useState } from "react";
import {
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextStyle,
  View,
} from "react-native";

/**
 * Feet + inches entry for a value that is STORED AND PRICED IN INCHES.
 *
 * Reps measure in feet and inches; typing 8'6" as "102" needs a calculator, and
 * that is the only thing this component changes. `value`/`onChangeText` are the
 * same inch STRING every call site already used, so no pricing, state shape or
 * renderer payload ever sees feet.
 *
 * Two SEPARATE boxes, not one split box: two inputs sharing a frame read as one
 * field with a stray line through it. The inches box shows a real 0 as soon as
 * the feet box has anything, so a flat 8ft wall is one keystroke and the field
 * still looks answered rather than half-filled.
 */

export function splitFtIn(inches: string): [string, string] {
  const n = parseFloat(inches);
  if (!isFinite(n) || n <= 0) return ["", ""];
  let ft = Math.floor(n / 12);
  let rem = Math.round((n - ft * 12) * 100) / 100;
  if (rem >= 12) {
    ft += 1;
    rem = 0;
  }
  return [ft ? String(ft) : "", rem ? String(rem) : ""];
}

export function joinFtIn(ft: string, inch: string): string {
  if (!ft.trim() && !inch.trim()) return "";
  const total = (parseFloat(ft) || 0) * 12 + (parseFloat(inch) || 0);
  return total > 0 ? String(Math.round(total * 100) / 100) : "";
}

// The caller hands us the style its single <TextInput> used to wear. Text props
// go on the numbers, everything else (border, background, padding) becomes each
// box — so a field keeps its own accent colours and every call site stays a
// one-line swap.
const TEXT_PROPS: readonly string[] = [
  "color",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "letterSpacing",
  "lineHeight",
  "textAlign",
];

function splitStyle(style: StyleProp<TextStyle>) {
  const flat: Record<string, any> = StyleSheet.flatten(style) || {};
  const text: Record<string, any> = {};
  const box: Record<string, any> = {};
  for (const [k, v] of Object.entries(flat)) {
    if (TEXT_PROPS.includes(k)) text[k] = v;
    // A width tuned for ONE box cannot hold two; box.flex/minWidth take over.
    else if (k !== "width" && k !== "minWidth" && k !== "maxWidth") box[k] = v;
  }
  return { text, box };
}

type Props = {
  value: string;
  onChangeText: (inches: string) => void;
  style?: StyleProp<TextStyle>;
  /** Shown in the FEET box only, while it is empty. */
  placeholder?: string;
  placeholderTextColor?: string;
};

export default function FtInInput({
  value,
  onChangeText,
  style,
  placeholder,
  placeholderTextColor,
}: Props) {
  const [pair, setPair] = useState(() => splitFtIn(value));
  // What we last emitted. Anything else arriving in `value` came from outside
  // (draft hydration, auto-relayout) and has to reset both boxes.
  const emitted = useRef(value);
  if (value !== emitted.current) {
    emitted.current = value;
    setPair(splitFtIn(value));
  }
  const [ft, inch] = pair;

  const emit = (f: string, i: string) => {
    setPair([f, i]);
    const out = joinFtIn(f, i);
    emitted.current = out;
    onChangeText(out);
  };

  const { text, box } = splitStyle(style);
  // Display-only. Kept out of state so backspacing the 0 cannot store "0" and
  // make an empty required field read as answered.
  const shownInch = !inch && ft.trim() ? "0" : inch;

  return (
    <View style={styles.row}>
      <View style={[styles.box, box]}>
        <TextInput
          style={[text, styles.num]}
          value={ft}
          onChangeText={(v) => emit(v, inch)}
          keyboardType="decimal-pad"
          selectTextOnFocus
          placeholder={placeholder}
          placeholderTextColor={placeholderTextColor ?? Colors.text.tertiary}
        />
        <Text style={[styles.unit, !ft && styles.unitIdle]}>ft</Text>
      </View>
      <View style={[styles.box, box]}>
        <TextInput
          style={[text, styles.num]}
          value={shownInch}
          onChangeText={(v) => emit(ft, v)}
          keyboardType="decimal-pad"
          selectTextOnFocus
        />
        <Text style={[styles.unit, !shownInch && styles.unitIdle]}>in</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Fills whatever column it is given. The number is a fixed width centred
  // with its unit rather than right-aligned across the box, so widening the
  // field never strands the value away from its "ft".
  row: { flexDirection: "row", gap: 6, flex: 1 },
  box: {
    flex: 1,
    minWidth: 58,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  // Fixed width, right-aligned: the number butts up against its unit so the two
  // read as one token, and a 1-digit value does not drift away from the "ft".
  num: {
    width: 36,
    padding: 0,
    textAlign: "right",
  },
  unit: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  unitIdle: { color: Colors.text.tertiary },
});
