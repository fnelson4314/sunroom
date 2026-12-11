// The pricing-definitions worksheet, one tap from every flow screen (user,
// 2026-10-26: reps look up what an option includes mid-appointment). The
// content is typed text (constants/definitions.ts), not the scanned PDF, so it
// is sharp at any size and searchable. Hidden in demo mode: it is Champion's.
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { DEFINITIONS, searchDefinitions } from "@/constants/definitions";
import { Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useFlowBar } from "@/hooks/useIsPhone";
import { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function DefinitionsButton() {
  const { definitionsWord } = useFlowBar();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Option definitions"
        style={({ pressed }) => [styles.headerBtn, pressed && styles.headerBtnPressed]}
        hitSlop={6}
      >
        <Icon name="book-open" size="sm" color={Colors.text.onPrimary} />
        {definitionsWord && <Text style={styles.headerBtnText}>Definitions</Text>}
      </Pressable>
      {open && <DefinitionsSheet onClose={() => setOpen(false)} />}
    </>
  );
}

export function DefinitionsSheet({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<string | null>(null);
  const shown = useMemo(
    () => searchDefinitions(query).filter((s) => !section || s.title === section),
    [query, section],
  );
  const total = shown.reduce((n, s) => n + s.rows.length, 0);
  // Full screen, over the app bar: it clears the status bar and the home bar
  // itself. The title and Done sat under an iPhone's Dynamic Island (2026-12-11).
  const insets = useSafeAreaInsets();

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="fullScreen">
      <View style={[styles.sheet, { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }]}>
        <View style={styles.head}>
        <View style={styles.top}>
          <Text style={styles.title}>Definitions</Text>
          <Button label="Done" variant="secondary" onPress={onClose} />
        </View>
        <View style={styles.searchWrap}>
          <Icon name="search" size="sm" color={Colors.text.tertiary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search, e.g. piers or skylight"
            placeholderTextColor={Colors.text.tertiary}
            style={styles.search}
            autoCorrect={false}
            accessibilityLabel="Search definitions"
          />
          {query !== "" && (
            <Pressable onPress={() => setQuery("")} hitSlop={8} accessibilityLabel="Clear search">
              <Icon name="x" size="sm" color={Colors.text.secondary} />
            </Pressable>
          )}
        </View>
        {/* A wrapping row, not a horizontal ScrollView: on web that collapsed
            to a few pixels high and cut every tab off (user, 2026-10-26). */}
        <View style={styles.tabs}>
          {[null, ...DEFINITIONS.map((s) => s.title)].map((t) => {
            const on = section === t;
            return (
              <Pressable
                key={t ?? "all"}
                onPress={() => setSection(t)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[styles.tab, on && styles.tabOn]}
              >
                <Text style={[styles.tabText, on && styles.tabTextOn]}>{t ? t.replace(/ \(.*/, "") : "All"}</Text>
              </Pressable>
            );
          })}
        </View>
        </View>

        <ScrollView contentContainerStyle={[styles.body, { paddingBottom: Space.xxl + insets.bottom }]} keyboardShouldPersistTaps="handled">
          {total === 0 && <Text style={styles.empty}>Nothing matches "{query}".</Text>}
          {shown.map((s) => (
            <View key={s.title} style={styles.section}>
              <Text style={styles.sectionTitle}>{s.title}</Text>
              {s.rows.map((r, i) => (
                <View key={`${r.name}-${i}`} style={styles.row}>
                  <Text style={styles.name}>{r.name}</Text>
                  {r.def !== "" && <Text style={styles.def}>{r.def}</Text>}
                  {r.note && (
                    <View style={styles.note}>
                      <Icon name="info" size="xs" color={Colors.text.secondary} />
                      <Text style={styles.noteText}>{r.note}</Text>
                    </View>
                  )}
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const COL = 860;

const styles = StyleSheet.create({
  headerBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    backgroundColor: "rgba(255,255,255,0.10)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    height: 40,
  },
  headerBtnPressed: { backgroundColor: "rgba(255,255,255,0.20)" },
  headerBtnText: { color: Colors.text.onPrimary, fontSize: FontSize.body, fontWeight: "600" },
  sheet: { flex: 1, backgroundColor: Colors.background },
  // Header, search and tabs share the cards' column, so the page reads as
  // one block instead of a full-width bar over a narrow list.
  head: {
    width: "100%",
    maxWidth: COL,
    alignSelf: "center",
    paddingHorizontal: Space.lg,
    paddingTop: Space.xl,
    paddingBottom: Space.md,
    gap: Space.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: FontSize.sectionTitle, fontWeight: "700", color: Colors.text.primary, letterSpacing: -0.4 },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    paddingHorizontal: Space.md,
    height: 48,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.md,
  },
  search: { flex: 1, fontSize: FontSize.body, color: Colors.text.primary, height: 48 },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm },
  tab: {
    paddingHorizontal: Space.md,
    height: 38,
    justifyContent: "center",
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
  },
  tabOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  tabText: { fontSize: FontSize.body, fontWeight: "600", color: Colors.text.primary },
  tabTextOn: { color: Colors.text.onPrimary },
  body: { padding: Space.lg, paddingBottom: Space.xxl, gap: Space.xl, maxWidth: COL, width: "100%", alignSelf: "center" },
  empty: { fontSize: FontSize.body, color: Colors.text.secondary },
  section: { gap: Space.sm },
  sectionTitle: { fontSize: FontSize.heading, fontWeight: "700", color: Colors.text.primary, marginBottom: 2 },
  row: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
    gap: Space.sm,
  },
  name: { fontSize: FontSize.callout, fontWeight: "700", color: Colors.text.primary },
  def: { fontSize: FontSize.body, color: Colors.text.primary, lineHeight: 24 },
  // The sheet's Comments column: set apart in a well, not just greyer text.
  note: {
    flexDirection: "row",
    gap: Space.sm,
    alignItems: "flex-start",
    backgroundColor: Colors.surfaceAlt,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
  },
  noteText: { flex: 1, fontSize: FontSize.small, color: Colors.text.secondary, lineHeight: 21 },
});
