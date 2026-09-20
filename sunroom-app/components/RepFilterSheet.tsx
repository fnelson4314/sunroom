import AsyncStorage from "@react-native-async-storage/async-storage";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Shadow, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

/**
 * Whose sessions the home list is showing.
 *
 *   "mine"  this rep's own, via /sessions/mine — the default, and the only
 *           thing a non-admin ever gets.
 *   "all"   everyone's, via /sessions/all.
 *   <id>    one salesperson's, filtered out of that same /sessions/all response.
 *
 * A rep id is filtered CLIENT-side on purpose. `/sessions/all` already returns
 * the owner of every row and admin.tsx already groups by exactly this field; a
 * `/sessions/by-rep/{id}` endpoint would be a second definition of "whose
 * session is this", living a service away from the two places that answer it.
 */
export type RepScope = "mine" | "all" | (string & {});

/**
 * The chosen scope, remembered across reloads.
 *
 * KEYED BY ACCOUNT. "whose sessions am I looking at" belongs to the person who
 * chose it: a shared or re-used device must not open on the previous admin's
 * view of someone else's work, and a sign-out is not guaranteed to run (a token
 * can simply expire). Same reason the catalog cache is brand-scoped.
 *
 * Reads and writes are wrapped because AsyncStorage is localStorage on web,
 * which throws outright in a private window with site data blocked. A scope
 * that cannot be remembered is a scope that stays "mine" -- never a home screen
 * that will not load.
 */
const scopeKey = (email: string | null | undefined) =>
  `sunroom.repScope.${(email || "anon").toLowerCase()}`;

export async function loadRepScope(
  email: string | null | undefined,
): Promise<RepScope | null> {
  try {
    const raw = await AsyncStorage.getItem(scopeKey(email));
    return raw || null;
  } catch {
    return null;
  }
}

export function saveRepScope(
  email: string | null | undefined,
  scope: RepScope,
): void {
  AsyncStorage.setItem(scopeKey(email), scope).catch(() => {});
}

type Props = {
  visible: boolean;
  value: RepScope;
  /** salesperson_id -> email, from /sessions/reps. */
  reps: Record<string, string>;
  onSelect: (next: RepScope) => void;
  onClose: () => void;
};

/** How a rep id reads with no email for it. Same fallback admin.tsx uses. */
export function repLabel(id: string, reps: Record<string, string>): string {
  if (id === "mine") return "My sessions";
  if (id === "all") return "All sessions";
  return reps[id] || `Rep ${id.slice(0, 8).toUpperCase()}`;
}

/**
 * The salesperson picker.
 *
 * Replaces a two-state toggle that switched the list the moment it was pressed.
 * With more than a couple of reps that is the wrong control: there was no way to
 * reach one person's work without reading every row, and the button could only
 * ever say "mine" or "everyone". A picker also has somewhere to put a search
 * box, which is what makes it usable once the team is longer than a screen.
 *
 * Deliberately NOT an OS picker. This app bans system dialogs outright
 * (utils/confirm.ts: Chrome's "prevent this page from creating additional
 * dialogs" checkbox can disable one permanently, and a control the user can
 * silently switch off is not one the app can depend on).
 */
export default function RepFilterSheet({
  visible,
  value,
  reps,
  onSelect,
  onClose,
}: Props) {
  const [q, setQ] = useState("");

  // Sorted by the label the admin actually reads, not by the uuid behind it.
  const ids = useMemo(
    () =>
      Object.keys(reps).sort((a, b) =>
        repLabel(a, reps).localeCompare(repLabel(b, reps)),
      ),
    [reps],
  );
  const needle = q.trim().toLowerCase();
  const matches = ids.filter(
    (id) => !needle || repLabel(id, reps).toLowerCase().includes(needle),
  );

  const choose = (next: RepScope) => {
    setQ("");
    onSelect(next);
    onClose();
  };

  const Row = ({ id, icon }: { id: RepScope; icon: "user" | "users" }) => {
    const active = value === id;
    return (
      <Pressable
        style={({ pressed }) => [
          styles.row,
          active && styles.rowActive,
          pressed && styles.rowPressed,
        ]}
        onPress={() => choose(id)}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
      >
        <Icon
          name={icon}
          size="sm"
          color={active ? Colors.primary : Colors.text.secondary}
        />
        <Text
          style={[styles.rowText, active && styles.rowTextActive]}
          numberOfLines={1}
        >
          {repLabel(id, reps)}
        </Text>
        {active ? <Icon name="check" size="sm" color={Colors.primary} /> : null}
      </Pressable>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* Swallows taps inside the sheet so they don't close it. */}
        <Pressable style={[styles.sheet, Shadow.lift]} onPress={() => {}}>
          <View style={styles.searchWrap}>
            <Icon name="search" size="sm" color={Colors.text.secondary} />
            <TextInput
              style={styles.search}
              value={q}
              onChangeText={setQ}
              placeholder="Search salespeople"
              placeholderTextColor={Colors.text.secondary}
              autoCorrect={false}
              autoCapitalize="none"
            />
            {q ? (
              <Pressable onPress={() => setQ("")} hitSlop={8}>
                <Icon name="x" size="sm" color={Colors.text.secondary} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            style={styles.list}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* The two whole-team scopes sit ABOVE the results and are never
                filtered by the query — they are the way back to a complete
                view, and typing a name should not hide it. */}
            <Row id="all" icon="users" />
            <Row id="mine" icon="user" />
            {matches.length ? <View style={styles.divider} /> : null}
            {matches.map((id) => (
              <Row key={id} id={id} icon="user" />
            ))}
            {needle && !matches.length ? (
              <Text style={styles.empty}>No salesperson matches “{q}”.</Text>
            ) : null}
            {!ids.length ? (
              <Text style={styles.empty}>No salespeople to filter by yet.</Text>
            ) : null}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.35)",
    justifyContent: "flex-start",
    alignItems: "center",
    paddingTop: 88,
    paddingHorizontal: Space.md,
  },
  sheet: {
    width: "100%",
    maxWidth: 420,
    maxHeight: "70%",
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    paddingVertical: Space.sm,
    // Shadow.lift is applied in the JSX rather than spread in here — see the note
    // on the split below.
  },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.xs,
    marginHorizontal: Space.sm,
    marginBottom: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.md,
    backgroundColor: Colors.background,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
  },
  list: { paddingHorizontal: Space.xs },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    paddingHorizontal: Space.sm,
    paddingVertical: 11,
    borderRadius: Radius.md,
  },
  rowActive: { backgroundColor: Colors.primaryTint },
  rowPressed: { opacity: 0.7 },
  divider: {
    height: Hairline.thin,
    backgroundColor: Colors.border,
    marginVertical: Space.xs,
    marginHorizontal: Space.sm,
  },
  search: {
    flex: 1,
    fontSize: FontSize.body,
    color: Colors.text.primary,
    paddingVertical: 4,
  },
  rowText: { flex: 1, fontSize: FontSize.body, color: Colors.text.primary },
  rowTextActive: { color: Colors.primary, fontWeight: "700" },
  empty: {
    fontSize: FontSize.caption,
    color: Colors.text.secondary,
    padding: Space.sm,
    textAlign: "center",
  },
});
