import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { FontSize } from "@/constants/Typography";
import { StyleSheet, Text, View } from "react-native";

/**
 * Why the field above this one is red: an engineering limit the design breaks.
 *
 * It sits UNDER THE FIELD rather than only in the blocker list at the bottom
 * of the step, because the rep is typing when he crosses the line and that is
 * the moment the correction is free. By the time he reads a list he has moved
 * on, and a hard limit he only learns about at Generate is one he has already
 * quoted the customer on.
 *
 * Renders nothing without a message, so a call site can drop it in
 * unconditionally instead of repeating a ternary.
 *
 * NOT `BlockedNote`, which is the boxed summary of everything still missing on
 * a step. Two of these on one screen would be two boxes competing with the
 * field they belong to; this is one line of red text against it.
 */
export default function LimitNote({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <View style={styles.row}>
      <Icon
        name="alert-triangle"
        size={13}
        color={Colors.status.failed}
        style={styles.icon}
      />
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "flex-start", gap: 5, marginTop: 4 },
  // Onto the first line's optical centre.
  icon: { marginTop: 1 },
  text: {
    flex: 1,
    fontSize: FontSize.small,
    lineHeight: 17,
    color: Colors.status.failed,
  },
});

/** The red box treatment, so the field and this note cannot drift apart. */
export const limitField = {
  borderColor: Colors.status.failed,
  borderWidth: 2,
} as const;
