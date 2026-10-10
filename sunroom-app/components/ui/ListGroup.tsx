import { Colors } from "@/constants/Colors";
import { Hairline, Radius } from "@/constants/Theme";
import { Children, Fragment, isValidElement } from "react";
import { StyleProp, StyleSheet, View, ViewStyle } from "react-native";

/**
 * A grouped list: one surface, rows separated by hairlines (2026-10 redesign).
 *
 * The line-item steps used to draw every option as its own bordered card with a
 * margin under it, inside a column that ALSO had a gap, so ten options were ten
 * floating boxes with a double gutter between each. That is the stock "card for
 * everything" look, and it made a ten-item list twice as tall as it needed to
 * be. A settings-style group is how iOS, and every pricing sheet a rep has
 * ever seen, shows a list of things you can tick.
 */
export default function ListGroup({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const rows = Children.toArray(children).filter(isValidElement);
  if (rows.length === 0) return null;
  return (
    <View style={[styles.group, style]}>
      {rows.map((row, i) => (
        <Fragment key={(row as any).key ?? i}>
          {i > 0 ? <View style={styles.divider} /> : null}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.border,
    marginLeft: 52,
  },
});
