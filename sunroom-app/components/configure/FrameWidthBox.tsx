import { selectAll } from "@/utils/selectAll";
import Icon from "@/components/ui/Icon";
import { limitField } from "@/components/ui/LimitNote";
import { Colors } from "@/constants/Colors";
import { Radius } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

/**
 * ONE frame-width box, at a wall end or between two units (user, 2026-10-08).
 * Shared by WallBuilder and ScreenRoomBuilder so the two builders cannot draw
 * the same control two ways -- the unit-lock work already paid for that once.
 *
 * Narrower and dashed beside the unit boxes so the row still reads as "the
 * units, with frames between them". Empty shows a placeholder 0, which is the
 * default and means "no frame". A set frame gets the same lock pill a pinned
 * unit width does; pressing it puts the frame back to 0.
 *
 * KEEP (user, 2026-10-20): where a KEEP object can be built around (glass
 * room, under an existing roof, something traced), the label is a toggle
 * between Frame/End and Keep instead, and the width means the object's width.
 */
export default function FrameWidthBox({
  gap,
  units,
  value,
  flagged,
  onChange,
  keep = false,
  onToggleKeep,
}: {
  /** 0 = left end, `units` = right end, otherwise between units gap and gap+1. */
  gap: number;
  units: number;
  value: string;
  flagged: boolean;
  onChange: (value: string) => void;
  /** This gap is a KEEP object, not a frame. */
  keep?: boolean;
  /** Present = the label toggles Frame/End <-> Keep. */
  onToggleKeep?: () => void;
}) {
  const set = (parseFloat(value) || 0) > 0;
  const end = gap === 0 || gap === units;
  const name =
    gap === 0
      ? "Left end"
      : gap === units
        ? "Right end"
        : `Frame between units ${gap} and ${gap + 1}`;
  if (onToggleKeep || keep)
    return (
      <View style={styles.cell}>
        <Pressable
          onPress={onToggleKeep}
          disabled={!onToggleKeep}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`${name}: ${keep ? "keep object" : "frame"}`}
          accessibilityHint="Activate to switch between a frame and a kept object."
          style={[styles.labelRow, styles.labelRowToggle, keep && styles.labelRowKeep]}
        >
          <Text style={[styles.label, styles.labelToggle, keep && styles.labelKeep]}>
            {keep ? "Keep" : end ? "End" : "Frame"}
          </Text>
          <Icon name="repeat" size={10} color={keep ? Colors.white : Colors.text.secondary} />
        </Pressable>
        <TextInput
          style={[styles.input, set && styles.inputSet, keep && styles.inputKeep, flagged && limitField]}
          value={value}
          placeholder="0"
          placeholderTextColor={Colors.text.secondary}
          onChangeText={onChange}
          keyboardType="decimal-pad"
          {...selectAll}
          accessibilityLabel={`${name} ${keep ? "keep object" : ""} width in inches`}
        />
      </View>
    );
  return (
    <View style={styles.cell}>
      <Pressable
        onPress={set ? () => onChange("") : undefined}
        disabled={!set}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`${name} width`}
        accessibilityHint={set ? "Activate to set this frame back to 0." : undefined}
        style={[styles.labelRow, set && styles.labelRowSet]}
      >
        <Text style={[styles.label, set && styles.labelSet]}>{end ? "End" : "Frame"}</Text>
        {set ? <Icon name="lock" size={11} color={Colors.primary} /> : null}
      </Pressable>
      <TextInput
        style={[styles.input, set && styles.inputSet, flagged && limitField]}
        value={value}
        placeholder="0"
        placeholderTextColor={Colors.text.secondary}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        {...selectAll}
        accessibilityLabel={`${name} width in inches`}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  cell: { alignItems: "center", gap: 2 },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: Radius.pill,
  },
  labelRowSet: { backgroundColor: Colors.primaryTint },
  label: { fontSize: FontSize.small, color: Colors.text.tertiary },
  labelSet: { color: Colors.primary, fontWeight: "700" },
  input: {
    width: 44,
    textAlign: "center",
    backgroundColor: Colors.surface,
    borderRadius: 6,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: Colors.border,
    padding: 6,
    fontSize: FontSize.body,
    color: Colors.text.primary,
  },
  labelRowToggle: { borderWidth: 1, borderColor: Colors.border },
  labelToggle: { color: Colors.text.secondary, fontWeight: "600" },
  // The keep colour is the 2D drawing's (canvasLook.existing), so the box and
  // the block it makes read as one thing.
  labelRowKeep: { backgroundColor: "#7d776d", borderColor: "#7d776d" },
  labelKeep: { color: Colors.white, fontWeight: "700" },
  inputKeep: { borderStyle: "solid", borderColor: "#7d776d", backgroundColor: "#f1efea" },
  inputSet: {
    borderStyle: "solid",
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
});
