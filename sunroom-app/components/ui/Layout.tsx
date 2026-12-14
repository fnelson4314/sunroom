import { Colors } from "@/constants/Colors";
import { Hairline, Layout as L, Space } from "@/constants/Theme";
import { useEffect, useRef } from "react";
import { ScrollView, StyleProp, StyleSheet, View, ViewStyle } from "react-native";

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
  innerStyle,
  maxHeight,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** The centred column inside: a screen whose content is wider than the
   *  usual column (the quote sheet) lines its footer up with it here. */
  innerStyle?: StyleProp<ViewStyle>;
  /** The tallest it may be before its own contents scroll. The bar is never
   *  squeezed, so on a short screen a tall one (the configurator's last
   *  step, at a larger text size) took all of it: nothing of the step showed
   *  and its last row sat under the home bar (sweep, 2026-12-14). */
  maxHeight?: number;
}) {
  const scroll = useRef<ScrollView>(null);
  const capped = maxHeight != null;
  // Show the scroll bar for a moment when the cap comes on: what is below
  // the fold (the free looks, the save link) is otherwise out of sight.
  useEffect(() => {
    if (!capped) return;
    const t = setTimeout(() => scroll.current?.flashScrollIndicators(), 500);
    return () => clearTimeout(t);
  }, [capped]);
  const inner = <Column style={[styles.footerInner, innerStyle]}>{children}</Column>;
  if (maxHeight == null) return <View style={[styles.footer, style]}>{inner}</View>;
  return (
    <View style={[styles.footer, { maxHeight }, style]}>
      <ScrollView ref={scroll} style={styles.footerScroll} bounces={false} keyboardShouldPersistTaps="handled">
        {inner}
      </ScrollView>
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
    // NEVER squeezed (2026-12-10). On an iPhone the long list above took the
    // room first and pressed this bar to 37pt of its 91, so its button spilled
    // out the bottom under the home-bar strip, cut in half. Browsers left it
    // alone, so no screenshot showed it; a readout on the device did.
    flexShrink: 0,
    backgroundColor: Colors.surface,
    borderTopWidth: Hairline.base,
    borderTopColor: Colors.border,
    paddingHorizontal: L.gutter,
    paddingTop: Space.md,
    paddingBottom: Space.xl,
  },
  footerInner: { gap: Space.md },
  footerScroll: { flexGrow: 0, flexShrink: 1 },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.border,
  },
});
