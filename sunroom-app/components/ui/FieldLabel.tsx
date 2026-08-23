import { Colors } from "@/constants/Colors";
import { FontSize, LineHeight, leading } from "@/constants/Typography";
import { StyleSheet, Text, View } from "react-native";

// Replaces configure.tsx's documented fragile spacing hack (fieldHint used a
// -8 negative margin that only worked because the parent happened to supply
// gap:12) with a real, self-contained gap between label and hint.
//
// No longer uppercase. Every field label in the configurator was set in
// letter-spaced caps, which gave nine steps of forms the same rubber-stamped
// rhythm and is measurably slower to read than sentence case. Caps are now
// reserved for genuine section labels (TOTAL, PREPARED FOR, STEP 3 OF 9) -
// see `Overline` in constants/Typography.ts. Hierarchy here comes from weight.
export default function FieldLabel({ label, hint }: { label: string; hint?: string }) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 3 },
  label: {
    fontSize: FontSize.callout,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  hint: {
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
    lineHeight: leading(FontSize.small, LineHeight.body),
  },
});
