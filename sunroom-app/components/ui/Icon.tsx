import Feather from "@expo/vector-icons/Feather";
import { Colors } from "@/constants/Colors";
import type { OpaqueColorValue, StyleProp, TextStyle } from "react-native";

/**
 * The app's ONE icon family.
 *
 * Feather, from `@expo/vector-icons` (already a dependency, so this added
 * nothing to the bundle). Uniform 2px stroke, geometric, quiet - it reads as
 * part of the type rather than competing with it, which is what a tool used at
 * arm's length needs.
 *
 * This replaced roughly forty text glyphs (☰ ▾ ✓ ✕ → ← ↗ ✎ ✦ 🔒 💾) that were
 * scattered through the screens. Those never aligned to the text baseline,
 * carried whatever weight the font felt like, and two of them rendered as
 * full-colour emoji in an otherwise monochrome UI.
 *
 * Note on the skill's preferred families (Phosphor / Hugeicons / Radix /
 * Tabler): those are React DOM packages and do not run under React Native.
 * Feather is the closest equivalent inside the RN-native package the project
 * already ships. One family, one stroke weight, no hand-rolled SVG paths.
 */

export type IconName = keyof typeof Feather.glyphMap;

/** Icon sizes, paired with the type scale rather than free-hand numbers. */
export const IconSize = {
  xs: 12, //  inline with caption text
  sm: 15, //  inline with body text, chip affordances
  md: 18, //  default - buttons, rows, headers
  lg: 22, //  section leads, primary actions
  xl: 28, //  screen-level status
  hero: 44, // full-screen success / failure states
} as const;

type Props = {
  name: IconName;
  size?: keyof typeof IconSize | number;
  color?: string | OpaqueColorValue;
  style?: StyleProp<TextStyle>;
};

export default function Icon({
  name,
  size = "md",
  color = Colors.text.secondary,
  style,
}: Props) {
  return (
    <Feather
      name={name}
      size={typeof size === "number" ? size : IconSize[size]}
      color={color}
      style={style}
    />
  );
}
