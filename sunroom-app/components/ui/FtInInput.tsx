import { Colors } from "@/constants/Colors";
import { FontSize } from "@/constants/Typography";
import { useRef, useState } from "react";
import { selectAllOnFocus } from "@/utils/selectAll";
import {
  Platform,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextStyle,
  View,
  ViewStyle,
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
  /** The outer row of the two boxes. Pass `{ flexBasis: 0 }` where the input
   *  sits in a ROW beside other things and should share the width from 0, as
   *  `flex: 1` used to make it everywhere (see styles.row). */
  containerStyle?: StyleProp<ViewStyle>;
  /** The inches box's share of the width against feet's 1 (default 0.62,
   *  see styles.boxIn). LineItemRow sizes both boxes for their digits and
   *  passes the ratio, so each gets exactly the width it was given. */
  inchFlex?: number;
  /** Shown in the FEET box only, while it is empty. */
  placeholder?: string;
  placeholderTextColor?: string;
};

export default function FtInInput({
  value,
  onChangeText,
  style,
  containerStyle,
  inchFlex,
  placeholder,
  placeholderTextColor,
}: Props) {
  const [pair, setPair] = useState(() => splitFtIn(value));
  const [inchFocused, setInchFocused] = useState(false);
  // Which box has the caret, so the BOX can say so. The inputs inside are
  // borderless, and the browser's own focus ring drew a black rectangle around
  // just the digits, inset in the box (2026-10 redesign).
  const [ftFocused, setFtFocused] = useState(false);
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
  // The 0 is a PLACEHOLDER wearing the text colour, not a value. It has to stay
  // out of state so an emptied box cannot store "0" and make a blank required
  // field read as answered — but as a real value it was also uneditable: you
  // could select-and-replace it, yet arrow-key past it and backspace did
  // nothing, because clearing the box just recomputed the same 0. A placeholder
  // has no cursor to get stuck behind. It also clears on FOCUS rather than on
  // the first keystroke: the box is empty the moment you tap it, so you type
  // into a blank field instead of around a digit that is about to vanish.
  const zeroInch = !inch && !!ft.trim() && !inchFocused;

  return (
    <View style={[styles.row, containerStyle]}>
      <View style={[styles.box, box, ftFocused && styles.boxFocused]}>
        <TextInput
          style={[text, styles.num]}
          value={ft}
          onFocus={(e) => { setFtFocused(true); selectAllOnFocus(e); }}
          onBlur={() => setFtFocused(false)}
          onChangeText={(v) => emit(v, inch)}
          keyboardType="decimal-pad"
          selectTextOnFocus={Platform.OS !== "web"}
          placeholder={placeholder}
          placeholderTextColor={placeholderTextColor ?? Colors.text.tertiary}
        />
        <Text pointerEvents="none" style={[styles.unit, !ft && styles.unitIdle]}>
          ft
        </Text>
      </View>
      <View
        style={[
          styles.box,
          styles.boxIn,
          box,
          inchFlex != null && { flex: inchFlex },
          inchFocused && styles.boxFocused,
        ]}
      >
        <TextInput
          style={[text, styles.num]}
          value={inch}
          onChangeText={(v) => emit(ft, v)}
          onFocus={(e) => { setInchFocused(true); selectAllOnFocus(e); }}
          onBlur={() => setInchFocused(false)}
          keyboardType="decimal-pad"
          selectTextOnFocus={Platform.OS !== "web"}
          placeholder={zeroInch ? "0" : undefined}
          placeholderTextColor={
            (text.color as string) ?? Colors.text.primary
          }
        />
        <Text
          pointerEvents="none"
          style={[styles.unit, !inch && !zeroInch && styles.unitIdle]}
        >
          in
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Fills whatever column it is given. NOT flex: 1 (user, 2026-12-10): that
  // is a basis of 0, and in a column that is only as tall as its contents
  // (Mount Height, a wall's Width and Height once Units wraps under them) iOS
  // gave the row no height at all, so the boxes hung over whatever came next.
  // A browser sizes it to its contents either way, so this only ever showed
  // on the device. Grow from the content instead; callers that put it in a
  // row beside other things pass containerStyle { flexBasis: 0 }.
  row: { flexDirection: "row", gap: 6, flexGrow: 1, flexShrink: 1 },
  box: {
    flex: 1,
    minWidth: 58,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  // INCHES IS NARROWER THAN FEET (user, 2026-09-20: the pair "looks confusing
  // and ugly"). Two identical boxes read as two equal fields, which is exactly
  // what this control is not: feet is the number the rep is really entering
  // and inches is a remainder of 0-11, never more than two digits. Sizing them
  // the same made the inches box look like it wanted a measurement of its own.
  //
  // `flex` and `minWidth` BOTH have to come down. minWidth is what decides
  // the width in a narrow column (the flex basis never gets a say), and it was
  // 58 on both, so shrinking the flex alone changed nothing where these
  // actually sit -- a wall-dimension row on a phone.
  boxIn: { flex: 0.62, minWidth: 40 },
  // The input FILLS the box: a 36px-wide input inside a full-width grey field is
  // a hitbox you have to aim at, and everywhere it misses is dead. Right-aligned
  // so the number still butts up against its unit and the two read as one token.
  // (Kept in FLOW rather than absolutely positioning the unit over it — an
  // absolute right:0 lands inside the parent's padding on native and outside it
  // on web, so the label would sit on the border in a browser.)
  // minWidth 0 is load-bearing on web: react-native-web renders a real <input>,
  // whose automatic minimum size is its ~20-character intrinsic width. A flex
  // child cannot shrink below that, so both boxes overflowed their grey field
  // and shoved the ft/in labels out of sight. (The old fixed width:36 capped the
  // automatic minimum, which is why this never showed up before.)
  boxFocused: { borderColor: Colors.primary },
  num: {
    flex: 1,
    minWidth: 0,
    padding: 0,
    textAlign: "right",
    // The box draws the focus; see boxFocused.
    outlineStyle: "none",
  } as any,
  unit: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  unitIdle: { color: Colors.text.tertiary },
});
