import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { StyleSheet, View, ViewProps } from "react-native";

type Props = ViewProps & {
  // Upgrades the hairline border to the blue "in-progress" treatment (e.g. a
  // saved draft) - per DESIGN.md, state is shown via border, not elevation.
  active?: boolean;
};

// DESIGN.md's card recipe: flat, hairline border, no shadow at rest. The one
// card primitive every screen's ad hoc card style should sit on.
//
// Cards are for things that are genuinely separate objects in a list (a
// session, a financing option). Grouping inside a screen is done with space
// and a hairline, not by nesting another card - see Layout.Divider.
export default function Card({ active, style, children, ...rest }: Props) {
  return (
    <View style={[styles.card, active && styles.active, style]} {...rest}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    padding: Space.lg,
    borderWidth: Hairline.thin,
    borderColor: Colors.border,
    gap: Space.sm,
  },
  active: {
    borderColor: Colors.primary,
    borderWidth: Hairline.thick,
  },
});
