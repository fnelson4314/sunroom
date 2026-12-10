import Icon, { IconName, IconSize } from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { usePressScale } from "@/hooks/usePressScale";
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from "react-native";

/**
 * The app's ONE button.
 *
 * Every screen used to hand-roll its own: twelve near-identical
 * `StyleSheet.create` blocks whose radii had drifted to 8, 10 and 12, whose
 * padding disagreed, and none of which used the pressed-state colours
 * (`primaryDark` / `accentDark`) that the palette had declared from the start.
 * Nothing in the app gave real press feedback as a result.
 *
 * Variants, and the ONE job each has:
 *   primary    the single dominant action on a screen (Next, Generate, Apply)
 *   secondary  its companion of lesser weight (Prev, Cancel, Back)
 *   tinted     an optional or early action (Preview design now, Continue)
 *   danger     destructive or leave-and-lose (Delete, Exit)
 *   ghost      a text-weight action inside dense content (Retry, Clear)
 *
 * Danger is the Reserved Red rule made mechanical: red is reachable only by
 * asking for it explicitly, so it cannot drift into being a second accent.
 */

type Variant = "primary" | "secondary" | "tinted" | "danger" | "ghost";
type Size = "sm" | "md" | "lg";

type Props = {
  label: string;
  onPress: () => void;
  variant?: Variant;
  size?: Size;
  /** Leading icon. Prefer this over prefixing the label with a glyph. */
  icon?: IconName;
  /** Trailing icon. `arrow-right` on a forward action, `share` on a share. */
  iconRight?: IconName;
  disabled?: boolean;
  /** Swaps the label for a spinner and blocks presses. */
  loading?: boolean;
  /** Stretch to fill its row (a footer's dominant action). */
  fill?: boolean;
  /**
   * Places the button on a dark surface (the generate screen sits over the
   * blurred house photo). Only the low-emphasis variants change: a white
   * `secondary` card would punch a hole in a dark composition, so it becomes a
   * translucent stroke instead. `primary` is unchanged, because Champion blue
   * has to stay the one colour that means "the way forward" on every screen.
   */
  onDark?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

export default function Button({
  label,
  onPress,
  variant = "primary",
  size = "md",
  icon,
  iconRight,
  disabled,
  loading,
  fill,
  onDark,
  style,
  accessibilityLabel,
}: Props) {
  const press = usePressScale();
  const off = disabled || loading;
  const tone = (onDark && DARK_TONES[variant]) || TONES[variant];
  const iconSize = size === "sm" ? IconSize.sm : IconSize.md;

  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      accessibilityLabel={accessibilityLabel ?? label}
      style={[fill && styles.fill, style]}
      {...press.handlers}
    >
      {({ pressed }) => (
        <Animated.View
          style={[
            styles.base,
            SIZES[size],
            tone.container,
            pressed && !off && tone.pressed,
            off && styles.disabled,
            fill && styles.fill,
            press.style,
          ]}
        >
          {loading ? (
            <ActivityIndicator size="small" color={tone.label.color} />
          ) : (
            <>
              {icon ? <Icon name={icon} size={iconSize} color={tone.label.color} /> : null}
              {/* An empty label is an icon-only button (a phone footer's Back);
                  accessibilityLabel then has to carry the name. */}
              {label ? (
                <Text
                  style={[styles.label, LABEL_SIZES[size], tone.label]}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              ) : null}
              {iconRight ? (
                <Icon name={iconRight} size={iconSize} color={tone.label.color} />
              ) : null}
            </>
          )}
        </Animated.View>
      )}
    </Pressable>
  );
}

/**
 * A circular icon-only button, for controls that sit over an image or in a
 * tight header where a label will not fit (back over a render, close on a
 * sheet). An accessibility label is REQUIRED: an icon alone is not a name.
 */
export function IconButton({
  name,
  onPress,
  accessibilityLabel,
  tone = "onSurface",
  size = "md",
  style,
}: {
  name: IconName;
  onPress: () => void;
  accessibilityLabel: string;
  tone?: "onSurface" | "onImage" | "primary";
  size?: "sm" | "md";
  style?: StyleProp<ViewStyle>;
}) {
  const press = usePressScale();
  const dim = size === "sm" ? 32 : 40;
  const t = ICON_BUTTON_TONES[tone];

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      style={style}
      {...press.handlers}
    >
      {({ pressed }) => (
        <Animated.View
          style={[
            styles.iconButton,
            { width: dim, height: dim, borderRadius: Radius.pill },
            t.container,
            pressed && t.pressed,
            press.style,
          ]}
        >
          <Icon name={name} size={size === "sm" ? "sm" : "md"} color={t.color} />
        </Animated.View>
      )}
    </Pressable>
  );
}

const TONES: Record<Variant, { container: ViewStyle; pressed: ViewStyle; label: { color: string } }> = {
  primary: {
    container: { backgroundColor: Colors.primary },
    pressed: { backgroundColor: Colors.primaryDark },
    label: { color: Colors.text.onPrimary },
  },
  // Ink on white with a control-weight outline. It used to set its label in the
  // secondary grey, which made every Back / Cancel look disabled next to its
  // primary.
  secondary: {
    container: {
      backgroundColor: Colors.surface,
      borderWidth: Hairline.base,
      borderColor: Colors.borderStrong,
    },
    pressed: { backgroundColor: Colors.surfaceAlt },
    label: { color: Colors.text.primary },
  },
  // A wash with no outline. Two outlines side by side (tinted next to
  // secondary) read as two equally weighted choices, which they are not.
  tinted: {
    container: { backgroundColor: Colors.primaryTint },
    pressed: { backgroundColor: "#D7E3F4" },
    label: { color: Colors.primary },
  },
  danger: {
    container: {
      backgroundColor: Colors.surface,
      borderWidth: Hairline.base,
      borderColor: Colors.accent,
    },
    pressed: { backgroundColor: Colors.accentTint },
    label: { color: Colors.accentDark },
  },
  ghost: {
    container: { backgroundColor: "transparent" },
    pressed: { backgroundColor: Colors.surfaceAlt },
    label: { color: Colors.primary },
  },
};

/** Overrides for `onDark`. Variants absent here keep their light-surface tone. */
const DARK_TONES: Partial<Record<Variant, (typeof TONES)[Variant]>> = {
  secondary: {
    container: {
      backgroundColor: "rgba(255,255,255,0.12)",
      borderWidth: Hairline.base,
      borderColor: "rgba(255,255,255,0.32)",
    },
    pressed: { backgroundColor: "rgba(255,255,255,0.22)" },
    label: { color: Colors.white },
  },
  ghost: {
    container: { backgroundColor: "transparent" },
    pressed: { backgroundColor: "rgba(255,255,255,0.14)" },
    label: { color: Colors.white },
  },
};

const ICON_BUTTON_TONES = {
  onSurface: {
    container: {
      backgroundColor: Colors.surface,
      borderWidth: Hairline.base,
      borderColor: Colors.border,
    },
    pressed: { backgroundColor: Colors.background },
    color: Colors.text.secondary,
  },
  onImage: {
    container: { backgroundColor: "rgba(11,27,51,0.55)" },
    pressed: { backgroundColor: "rgba(11,27,51,0.75)" },
    color: Colors.white,
  },
  primary: {
    container: { backgroundColor: Colors.primary },
    pressed: { backgroundColor: Colors.primaryDark },
    color: Colors.text.onPrimary,
  },
} as const;

// Fixed heights, not padding-derived ones, so a button with an icon and one
// without sit level in the same row, and a row of mixed sizes is a choice.
const SIZES: Record<Size, ViewStyle> = {
  sm: { minHeight: 36, paddingHorizontal: Space.md, gap: 6 },
  md: { minHeight: 46, paddingHorizontal: Space.lg, gap: Space.sm },
  lg: { minHeight: 54, paddingHorizontal: Space.xl, gap: Space.sm },
};

const LABEL_SIZES: Record<Size, { fontSize: number }> = {
  sm: { fontSize: FontSize.small },
  md: { fontSize: FontSize.callout },
  lg: { fontSize: FontSize.label },
};

const styles = StyleSheet.create({
  base: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.md,
  },
  // Semibold, not bold: in Barlow a 700 label on a 54px button shouts.
  label: { fontWeight: "600", letterSpacing: 0.1 },
  // Colour is never removed on a disabled control, only faded, so the control
  // keeps its identity and the layout does not shift.
  disabled: { opacity: 0.4 },
  // GROW, never flex: 1 (2026-12-10). flex: 1 sizes from zero, and on iOS a
  // flex: 1 button alone in a footer (a column that sizes to its content) got
  // zero height: the footer shrank to its 37pt of padding and the button hung
  // out under it, cut in half behind the home-bar strip, on every screen with
  // a full-width bottom button. A browser sizes it to its content instead, so
  // no browser screenshot ever showed it; Yoga (iOS's layout engine) run on
  // the same tree reproduced the 37 exactly. Growing from the button's own
  // size keeps it whole alone or in a row.
  fill: { flexGrow: 1, flexShrink: 1 },
  iconButton: { alignItems: "center", justifyContent: "center" },
});
