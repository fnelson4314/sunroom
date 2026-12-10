import { Colors } from "@/constants/Colors";
import { Hairline, Layout as L, Space } from "@/constants/Theme";
import { readBox } from "@/components/ScreenFrame";
import { useRef } from "react";
import { StyleProp, StyleSheet, View, ViewStyle } from "react-native";

/**
 * Column: the single centred content column.
 *
 * DESIGN.md always described the app as "a centered column capped at roughly
 * 800px wide on iPad/web", but nothing in the code enforced it - so in a wide
 * browser window the session cards, the configurator rows and the quote all
 * stretched edge to edge and the app read as an unstyled form. This is the
 * component that actually makes the written rule true.
 *
 * On a phone or a portrait tablet it is a no-op: `width: 100%` up to the cap.
 */
export function Column({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return <View style={[styles.column, style]}>{children}</View>;
}

/**
 * StickyFooter: the anchor at the bottom of every input/output screen.
 *
 * A running total on the left, actions on the right. It is the one layout
 * element repeated verbatim across the flow, so a rep always knows where the
 * way forward is without looking for it. Previously each screen rebuilt it,
 * which is why its padding and border had drifted apart between screens.
 */
export function StickyFooter({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const ref = useRef<View>(null);
  return (
    <View ref={ref} onLayout={() => readBox("footer", ref.current)} style={[styles.footer, style]}>
      <Column style={styles.footerInner}>{children}</Column>
    </View>
  );
}

/**
 * A section heading inside a screen. Space and weight separate sections, not
 * another nested white card - a stack of cards inside cards is what made every
 * screen read the same.
 */
export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.divider, style]} />;
}

const styles = StyleSheet.create({
  column: {
    width: "100%",
    maxWidth: L.maxWidth,
    alignSelf: "center",
  },
  footer: {
    backgroundColor: Colors.surface,
    borderTopWidth: Hairline.base,
    borderTopColor: Colors.border,
    paddingHorizontal: L.gutter,
    paddingTop: Space.md,
    paddingBottom: Space.xl,
  },
  footerInner: { gap: Space.md },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.border,
  },
});
