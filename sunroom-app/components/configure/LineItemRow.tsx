import Money from "@/components/ui/Money";
import FtInInput from "@/components/ui/FtInInput";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, Numeric } from "@/constants/Typography";
import { useFontScale } from "@/hooks/useIsPhone";
import { useEffect, useRef } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

type Props = {
  name: string;
  unitPrice: number;
  unitType: string;
  isChecked: boolean;
  quantity: string;
  // Raw sub-inputs for sq_ft ([w, l]) and lin_ft ([a, b, c]), in inches. These
  // live in configure state, NOT local state: the row unmounts every time the
  // rep leaves the step, and local state took the typed numbers with it while
  // the checkmark and price stayed (user 2026-08-24). `quantity` is derived
  // from these and cannot be inverted back into them.
  dims: string[];
  onToggle: () => void;
  onQuantityChange: (value: string) => void;
  onDimsChange: (dims: string[], quantity: string) => void;
  /** A choice that belongs to this row, shown under it once it is ticked. */
  children?: React.ReactNode;
};

/**
 * How wide the W x L and A + B + C fields are, from the phone's text size.
 *
 * They used to share the row from a width of 0. On a phone the row is about
 * 270 wide, so a W x L pair got about 17px of room for its feet digits and
 * none for its inches: "you can basically only see one digit at a time, if a
 * digit at all" (user, 2026-12-14). Each box is now as wide as its digits
 * need: a 1px border and 8px of padding on each side, then the digits, the
 * 4px gap and the "ft" or "in". Apple's system font, measured on the Mac
 * (2026-12-14): 17pt semibold "888" is 33 wide, so 11 a digit; 15pt semibold
 * "in" is 12.8, so 13. Feet holds three digits ("120 ft"), inches two
 * ("11 in"; line items are priced in whole feet, so nobody needs 6.5), and
 * inches stays the narrower box (FtInInput, styles.boxIn). Clamped at 2x:
 * past that a term simply takes the whole line (styles.term).
 */
export function dimSizes(fontScale: number) {
  const s = Math.min(Math.max(fontScale || 1, 1), 2);
  const frame = 2 * 1 + 2 * 8;
  const ft = Math.ceil(frame + (3 * 11 + 4 + 13) * s);
  const inch = Math.ceil(frame + (2 * 11 + 4 + 13) * s);
  // The x, + or = sits in a slot of its own to the left of each field, so on
  // a phone the fields stack like a sum on paper with the signs in a column.
  // A 17pt x, + or = is 10.3 wide.
  const op = Math.ceil(14 * s);
  return {
    ft,
    inch,
    op,
    term: op + OP_GAP + ft + FTIN_GAP + inch,
    // The plain Quantity box: its 12px padding each side and four digits.
    quantity: Math.ceil(2 + 2 * 12 + 46 * s),
  };
}
/** Between the sign and its field (styles.term). */
const OP_GAP = 6;
/** Between the feet and inches boxes (FtInInput styles.row). */
const FTIN_GAP = 6;

const formatUnitType = (unitType: string): string => {
  const labels: Record<string, string> = {
    sq_ft: "sq ft",
    lin_ft: "lin ft",
    each: "each",
    per_step: "per step",
    per_job: "per job",
    per_room: "per room",
    per_ft: "per ft",
    hour: "hour",
  };
  return labels[unitType] || unitType;
};

export default function LineItemRow({
  name,
  unitPrice,
  unitType,
  isChecked,
  quantity,
  dims,
  onToggle,
  onQuantityChange,
  onDimsChange,
  children,
}: Props) {
  const isSqFt = unitType === "sq_ft";
  const isLinFt = unitType === "lin_ft";

  const [sqW, sqL] = [dims[0] ?? "", dims[1] ?? ""];
  const [linA, linB, linC] = [dims[0] ?? "", dims[1] ?? "", dims[2] ?? ""];

  // Inputs are in inches. Convert to ceiling feet for pricing.
  // sq ft: ceil(W_in / 12) × ceil(L_in / 12)
  const handleSqChange = (w: string, l: string) => {
    const wFt = Math.ceil((parseFloat(w) || 0) / 12);
    const lFt = Math.ceil((parseFloat(l) || 0) / 12);
    const result = wFt * lFt;
    onDimsChange([w, l], result > 0 ? String(result) : "");
  };

  // lin ft: ceil(sum of all inches / 12)
  const handleLinChange = (a: string, b: string, c: string) => {
    const totalIn =
      (parseFloat(a) || 0) + (parseFloat(b) || 0) + (parseFloat(c) || 0);
    const result = totalIn > 0 ? Math.ceil(totalIn / 12) : 0;
    onDimsChange([a, b, c], result > 0 ? String(result) : "");
  };

  const lineTotal = isChecked ? unitPrice * (parseFloat(quantity) || 0) : 0;
  const size = dimSizes(useFontScale());

  // The quantity field takes the focus when the rep TICKS the item, so they
  // can type the number straight away. Not when a step opens with an item
  // already ticked and its quantity still empty: that threw the keyboard over
  // half the screen every time Electrical was opened (iPhone SE simulator,
  // 2026-12-14). On the render that ticks it, the ref still holds false.
  const wasChecked = useRef(isChecked);
  const justTicked = isChecked && !wasChecked.current;
  useEffect(() => {
    wasChecked.current = isChecked;
  }, [isChecked]);

  // A ROW IN A GROUP (components/ui/ListGroup), not a card of its own: the
  // group draws the surface and the dividers. Checked is the checkbox itself
  // plus the row's total appearing on the right; the row no longer floods blue,
  // so a step with six items ticked is still readable as a list.
  return (
    <View style={styles.container}>
      <Pressable
        style={({ hovered }: any) => [styles.topRow, hovered && styles.topRowHover]}
        onPress={onToggle}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: isChecked }}
        accessibilityLabel={name}
      >
        <View style={[styles.checkbox, isChecked && styles.checkboxChecked]}>
          {isChecked && <Icon name="check" size={15} color={Colors.white} />}
        </View>
        <View style={styles.nameBlock}>
          <Text style={styles.name}>{name}</Text>
          <Text style={styles.unitPrice}>
            <Money text={`$${unitPrice.toLocaleString()}`} /> /{" "}
            {formatUnitType(unitType)}
          </Text>
        </View>
        {isChecked && quantity !== "" && (
          <Money style={styles.lineTotal} text={`$${lineTotal.toLocaleString()}`} />
        )}
      </Pressable>

      {/* Quantity inputs, only when checked */}
      {isChecked && (isSqFt || isLinFt) && (
        // W x L or A + B + C, a TERM at a time: each field carries the sign
        // in front of it, so when the row wraps the sign goes with its field
        // and the fields line up under each other. The first field's slot is
        // empty; the row starts that slot's width left of the name, so the
        // fields still line up with it.
        <View style={[styles.dimRow, { paddingLeft: NAME_LEFT - size.op - OP_GAP }]}>
          {(isSqFt ? [sqW, sqL] : [linA, linB, linC]).map((v, i, all) => (
            <View key={i} style={[styles.term, { width: size.term }]}>
              <Text style={[styles.op, { width: size.op }]}>
                {i === 0 ? "" : isSqFt ? "×" : "+"}
              </Text>
              <FtInInput
                containerStyle={styles.termField}
                style={[styles.quantityInput, styles.dimBox]}
                inchFlex={size.inch / size.ft}
                value={v}
                onChangeText={(next) => {
                  const d = all.map((x, j) => (j === i ? next : x));
                  if (isSqFt) handleSqChange(d[0], d[1]);
                  else handleLinChange(d[0], d[1], d[2]);
                }}
                placeholder={isSqFt ? (i === 0 ? "W" : "L") : undefined}
              />
            </View>
          ))}
          <View style={styles.resultTerm}>
            <Text style={[styles.op, { width: size.op }]}>=</Text>
            <Text style={styles.unitLabel}>
              {quantity ? `${quantity} ` : ""}
              {isSqFt ? "sq ft" : "lin ft"}
            </Text>
          </View>
        </View>
      )}

      {isChecked && !isSqFt && !isLinFt && (
        <View style={styles.quantityRow}>
          <Text style={styles.quantityLabel}>Quantity:</Text>
          <TextInput
            style={[styles.quantityInput, { minWidth: size.quantity }]}
            value={quantity}
            onChangeText={onQuantityChange}
            keyboardType="decimal-pad"
            placeholder=""
            placeholderTextColor={Colors.text.tertiary}
            autoFocus={justTicked && quantity === ""}
          />
          <Text style={styles.unitLabel}>{formatUnitType(unitType)}</Text>
        </View>
      )}
      {isChecked && children ? <View style={styles.choice}>{children}</View> : null}
    </View>
  );
}

/** Where the name starts: the row's 16px gutter, the 22px box, the 14px gap. */
const NAME_LEFT = Space.lg + 22 + 14;

const styles = StyleSheet.create({
  container: { backgroundColor: Colors.surface },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: Space.lg,
  },
  topRowHover: { backgroundColor: Colors.surfaceAlt },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  checkboxChecked: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  nameBlock: { flex: 1, gap: 2 },
  name: {
    fontSize: FontSize.body,
    fontWeight: "500",
    color: Colors.text.primary,
  },
  unitPrice: { ...Numeric, fontSize: FontSize.caption, color: Colors.text.tertiary },
  lineTotal: {
    ...Numeric,
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
    flexShrink: 0,
  },
  quantityRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: Space.sm,
    paddingLeft: NAME_LEFT,
    paddingRight: Space.lg,
    paddingBottom: 14,
  },
  // paddingLeft comes from dimSizes (the sign's slot sits left of the name).
  dimRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    columnGap: Space.sm,
    rowGap: Space.sm,
    paddingRight: Space.lg,
    paddingBottom: 14,
  },
  // A fixed width (dimSizes), so every field is the same size on every line
  // and every device. maxWidth: at a huge text size a term takes the line.
  term: {
    flexDirection: "row",
    alignItems: "center",
    gap: OP_GAP,
    maxWidth: "100%",
  },
  termField: { flex: 1 },
  resultTerm: {
    flexDirection: "row",
    alignItems: "center",
    gap: OP_GAP,
    flexShrink: 1,
  },
  op: {
    fontSize: FontSize.callout,
    color: Colors.text.secondary,
    textAlign: "center",
  },
  quantityLabel: {
    fontSize: FontSize.small,
    color: Colors.text.secondary,
    fontWeight: "500",
  },
  // The ft and in boxes: 8px padding, not 12, so the room goes to digits.
  dimBox: { paddingHorizontal: Space.sm },
  quantityInput: {
    backgroundColor: Colors.surface,
    borderWidth: Hairline.base,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
    minWidth: 72,
    textAlign: "center",
  },
  choice: { paddingLeft: NAME_LEFT, paddingRight: Space.lg, paddingBottom: 14 },
  unitLabel: { fontSize: FontSize.small, color: Colors.text.secondary },
});
