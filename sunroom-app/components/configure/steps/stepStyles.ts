import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, LineHeight, Numeric, leading } from "@/constants/Typography";
import { StyleSheet } from "react-native";

// The handful of styles every wizard step shares (title, subtotal row, field
// grouping, text input), pulled out once instead of copy-pasted per step file.
export const stepStyles = StyleSheet.create({
  stepContent: { gap: Space.lg },
  stepTitle: {
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.3,
    lineHeight: leading(FontSize.title, LineHeight.heading),
    marginBottom: Space.xs,
  },
  stepTitleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  stepSubtotal: {
    ...Numeric,
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  // Wrapper for a group of fields: gives FieldLabel/hint pairs the same
  // vertical rhythm as the top-level stepContent.
  fieldBlock: { gap: Space.md },
  textInput: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.sm,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    padding: Space.md,
    fontSize: FontSize.callout,
    color: Colors.text.primary,
  },
  notesInput: { height: 96, textAlignVertical: "top" },
});
