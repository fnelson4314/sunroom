import { Colors } from "@/constants/Colors";
import { FontSize } from "@/constants/Typography";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";

/**
 * THE wall A/B/C picker. WallBuilder and ScreenRoomBuilder each had a
 * byte-identical copy of this row, which is how two copies of one rule drift.
 *
 * A wall with no width or no height has not been filled out, and it BLOCKS
 * generation — `dimBlockers` in useConfigureState uses the same
 * `!widthIn || !heightIn` test, and a 3-wall room let A and C sit blank because
 * their tabs were never opened. Nothing on this screen said so: the tabs looked
 * identical whether a wall was finished or untouched, and the only hint was a
 * blocker message on a different screen. An unfilled tab now wears the alert
 * border and a dot, and goes quiet the moment both dimensions are in.
 */
type WallLike<Id extends string = string> = {
  id: Id;
  widthIn: string;
  heightIn: string;
};

export const wallNeedsDims = (w: { widthIn: string; heightIn: string }) =>
  !w.widthIn || !w.heightIn;

// Generic on the id so a caller keeps its own "A" | "B" | "C" union all the way
// through onChange — widening it to string here would push a cast onto both.
export default function WallTabs<Id extends string>({
  walls,
  activeWallId,
  onChange,
}: {
  walls: readonly WallLike<Id>[];
  activeWallId: Id;
  onChange: (id: Id) => void;
}) {
  if (walls.length < 2) return null;
  return (
    <View style={styles.row} {...({ dataSet: { watchAllow: "1" } } as any)}>
      {walls.map((w) => {
        const active = activeWallId === w.id;
        const needs = wallNeedsDims(w);
        return (
          <TouchableOpacity
            key={w.id}
            style={[
              styles.tab,
              needs && styles.tabNeeds,
              active && styles.tabActive,
            ]}
            onPress={() => onChange(w.id)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={
              needs ? `Wall ${w.id}, needs dimensions` : `Wall ${w.id}`
            }
          >
            {needs && (
              <View
                style={[styles.dot, active && styles.dotOnActive]}
              />
            )}
            <Text
              style={[
                styles.text,
                needs && styles.textNeeds,
                active && styles.textActive,
              ]}
            >
              Wall {w.id}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 8 },
  tab: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  // Unfilled: the alert border, a tinted ground and a dot. Three cues rather
  // than one, because a 1.5px border change on a small tab is easy to miss at
  // arm's length on an iPad in daylight.
  tabNeeds: {
    borderColor: Colors.status.failed,
    borderWidth: 2,
    backgroundColor: Colors.surfaceAlt,
  },
  // Selected still wins the fill — an unfilled wall the rep is CURRENTLY on
  // must read as selected first. The dot turns white and carries the warning.
  tabActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.status.failed,
  },
  dotOnActive: { backgroundColor: "#fff" },
  text: {
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  textNeeds: { color: Colors.status.failed },
  textActive: { color: "#fff" },
});
