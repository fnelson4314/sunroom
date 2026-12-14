import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Column } from "@/components/ui/Layout";
import Segmented from "@/components/ui/Segmented";
import { SkeletonList } from "@/components/ui/Skeleton";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useAuth } from "@/contexts/Auth";
import { useIsPhone, useTextWidth } from "@/hooks/useIsPhone";
import {
  type Feedback,
  type FeedbackStatus,
  listFeedback,
  updateFeedback,
} from "@/services/api";
import { notice } from "@/utils/confirm";
import { router } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Linking, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

/**
 * The owner's feedback inbox (user, 2026-10-14: "a separate admin dashboard
 * just for me"). Admin-only on the server as well as here; today the owner's
 * is the only admin account.
 *
 * APPROVE IS A QUEUE, NOT A TRIGGER. An approved item's PROMPT (the rep's
 * words, rewritten here as needed) is what the agent works from, through the
 * `feedback-queue` skill (.claude/skills/), which reads approved rows, builds,
 * tests and deploys one at a time, and marks each Done. Nothing on this
 * screen runs code: the rep's text is untrusted, and the owner editing it into
 * the prompt IS the review.
 */
const FILTERS = [
  { key: "new", label: "New" },
  { key: "approved", label: "Approved" },
  { key: "done", label: "Done" },
  { key: "denied", label: "Denied" },
  { key: "all", label: "All" },
] as const;
type Filter = (typeof FILTERS)[number]["key"];

const KIND_LABEL = { bug: "Bug", change: "Change", feature: "New feature" } as const;
const KIND_COLOR = {
  bug: Colors.status.failed,
  change: Colors.status.generating,
  feature: Colors.primary,
} as const;

/** Opens the mail app addressed to the rep. Exported for the test. */
export function mailtoFor(f: Pick<Feedback, "submitter_email" | "kind" | "description">) {
  if (!f.submitter_email) return null;
  const subject = `Your ${KIND_LABEL[f.kind].toLowerCase()} suggestion for the sales app`;
  const quoted = f.description.split("\n").map((l) => `> ${l}`).join("\n");
  return (
    `mailto:${encodeURIComponent(f.submitter_email)}` +
    `?subject=${encodeURIComponent(subject)}` +
    `&body=${encodeURIComponent(`\n\nYou wrote:\n${quoted}`)}`
  );
}

export default function FeedbackScreen() {
  const { isAdmin } = useAuth();
  const [items, setItems] = useState<Feedback[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("new");
  const phone = useIsPhone();
  const textW = useTextWidth();

  const load = useCallback(async () => {
    setError(null);
    try {
      setItems(await listFeedback());
    } catch (e: any) {
      setError(e?.message || "Couldn't load feedback.");
    }
  }, []);
  useEffect(() => {
    if (isAdmin) load();
  }, [isAdmin, load]);

  if (!isAdmin) {
    return (
      <View style={styles.centered}>
        <Icon name="lock" size="xl" color={Colors.text.tertiary} />
        <Text style={styles.muted}>This page is for admins.</Text>
        <Button label="Go back" icon="arrow-left" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.centered}>
        <Text style={styles.muted}>{error}</Text>
        <Button label="Retry" icon="refresh-cw" onPress={load} />
      </View>
    );
  }
  if (!items) {
    return (
      <View style={styles.container}>
        <Column>
          <SkeletonList />
        </Column>
      </View>
    );
  }

  const counts = Object.fromEntries(
    FILTERS.map((f) => [f.key, f.key === "all" ? items.length : items.filter((i) => i.status === f.key).length]),
  );
  const shown = filter === "all" ? items : items.filter((i) => i.status === filter);
  const replace = (f: Feedback) => setItems((xs) => (xs ?? []).map((x) => (x.id === f.id ? f : x)));

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.scroll}>
      <Column style={styles.column}>
        {/* Five positions with their counts need 407 pt in Apple's font, more
            than any phone has (measured 2026-12-14): on a phone the switch
            fills the row, and the counts show only where they fit, as on
            Home. This page is admin-only, so the device sweep never saw it. */}
        <Segmented
          options={FILTERS.map((f) => ({ ...f, count: counts[f.key] }))}
          value={filter}
          onChange={setFilter}
          accessibilityLabel="Which feedback to show"
          fill={phone}
          counts={!phone || textW >= 410}
        />
        {shown.length === 0 ? <Text style={styles.muted}>Nothing here.</Text> : null}
        {shown.map((f) => (
          <FeedbackCard key={f.id} item={f} onSaved={replace} />
        ))}
      </Column>
    </ScrollView>
  );
}

function FeedbackCard({ item, onSaved }: { item: Feedback; onSaved: (f: Feedback) => void }) {
  // The prompt starts EMPTY (security audit 2026-11, M-6): it goes to an agent
  // with build access, so it is the owner's words, never the rep's by default.
  // "Use the rep's words" is there, but it has to be pressed.
  const [prompt, setPrompt] = useState(item.prompt ?? "");
  const [busy, setBusy] = useState<FeedbackStatus | "save" | null>(null);
  const edited = prompt !== (item.prompt ?? "");
  const hasPrompt = prompt.trim().length > 0;
  const mailto = mailtoFor(item);

  const save = async (status?: FeedbackStatus) => {
    setBusy(status ?? "save");
    try {
      onSaved(await updateFeedback(item.id, { prompt, ...(status ? { status } : {}) }));
    } catch (e: any) {
      notice(e?.message || "Couldn't save. Try again.", "Not saved");
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <Text style={[styles.kind, { color: KIND_COLOR[item.kind] }]}>{KIND_LABEL[item.kind]}</Text>
        <Text style={styles.meta}>
          {item.submitter_name || item.submitter_email || "Unknown rep"} ·{" "}
          {new Date(item.created_at).toLocaleDateString()}
          {item.status !== "new" ? ` · ${item.status}` : ""}
        </Text>
      </View>
      <Text style={styles.original}>{item.description}</Text>
      {item.session_id ? (
        <Button
          label="Open the design"
          icon="external-link"
          variant="ghost"
          size="sm"
          onPress={() => router.push(`/session/${item.session_id}`)}
          style={styles.alignStart}
        />
      ) : null}
      {item.context ? (
        <Text style={styles.context} numberOfLines={2}>
          {Object.entries(item.context)
            .filter(([k]) => k !== "userAgent")
            .map(([k, v]) => `${k}: ${String(v)}`)
            .join(" · ")}
        </Text>
      ) : null}
      <Text style={styles.label}>Prompt for the agent (write it before approving)</Text>
      {!hasPrompt ? (
        <Button
          label="Use the rep's words"
          variant="ghost"
          size="sm"
          onPress={() => setPrompt(item.description)}
          style={styles.alignStart}
        />
      ) : null}
      <TextInput
        style={styles.prompt}
        value={prompt}
        onChangeText={setPrompt}
        multiline
        maxLength={8000}
        accessibilityLabel="Prompt for the agent"
      />
      <View style={styles.actions}>
        {item.status !== "approved" && item.status !== "done" ? (
          <Button label="Approve" icon="check" onPress={() => save("approved")} loading={busy === "approved"} disabled={!hasPrompt} />
        ) : null}
        {item.status !== "denied" ? (
          <Button label="Deny" icon="x" variant="danger" onPress={() => save("denied")} loading={busy === "denied"} />
        ) : null}
        {item.status === "approved" ? (
          <Button label="Mark done" icon="check-circle" variant="secondary" onPress={() => save("done")} loading={busy === "done"} />
        ) : null}
        {item.status !== "new" ? (
          <Button label="Back to new" variant="ghost" onPress={() => save("new")} loading={busy === "new"} />
        ) : null}
        {edited ? (
          <Button label="Save prompt" variant="secondary" onPress={() => save()} loading={busy === "save"} />
        ) : null}
        {mailto ? (
          <Button label="Email" icon="mail" variant="tinted" onPress={() => Linking.openURL(mailto)} />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  scroll: { paddingVertical: Space.lg },
  column: { gap: Space.md, paddingHorizontal: Space.lg },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", gap: Space.md, padding: Space.xl },
  muted: { fontSize: FontSize.body, color: Colors.text.secondary, textAlign: "center" },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    padding: Space.lg,
    gap: Space.sm,
  },
  headRow: { flexDirection: "row", alignItems: "baseline", gap: Space.sm, flexWrap: "wrap" },
  kind: { fontSize: FontSize.small, fontWeight: "700", textTransform: "uppercase" },
  meta: { fontSize: FontSize.small, color: Colors.text.tertiary },
  original: { fontSize: FontSize.body, color: Colors.text.primary },
  context: { fontSize: FontSize.caption, color: Colors.text.tertiary },
  label: { fontSize: FontSize.small, fontWeight: "600", color: Colors.text.secondary, marginTop: Space.sm },
  prompt: {
    minHeight: 110,
    borderWidth: Hairline.base,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.md,
    padding: Space.md,
    fontSize: FontSize.body,
    color: Colors.text.primary,
    textAlignVertical: "top",
    backgroundColor: Colors.surfaceAlt,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm, marginTop: Space.xs },
  alignStart: { alignSelf: "flex-start" },
});
