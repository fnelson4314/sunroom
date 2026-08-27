import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, Numeric } from "@/constants/Typography";
import {
  activateCheckpoint,
  createCheckpoint,
  getSession,
  renameCheckpoint,
  type Checkpoint,
} from "@/services/api";
import { confirmLeave } from "@/utils/confirm";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

/**
 * Restore points inside one session.
 *
 * Regenerating after a tweak used to overwrite the row's renders AND its config,
 * so a design the customer liked was gone the moment you tried an alternative.
 * Every completed generation is now a checkpoint; this strip switches between
 * them, and switching restores the config and price along with the picture —
 * otherwise the quote would price a configuration that is not the one on screen.
 *
 * The list is server-owned. This component never rebuilds a design locally: it
 * asks the backend to activate one and takes back whatever URLs it says are
 * live, so "what a switch restores" has exactly one implementation.
 *
 * Hidden below two checkpoints. With one there is nothing to switch to, and the
 * render gallery underneath already covers "versions of this design" — the strip
 * appears at the second generation, which is the moment it starts being useful
 * and the moment the old design would previously have been destroyed.
 */
export default function CheckpointStrip({
  sessionId,
  onActivated,
}: {
  sessionId: string;
  // The activated checkpoint's render list and the fingerprint of the inputs
  // that produced it, so the editor can swap its gallery and Generate can
  // recognise the restored config as already rendered.
  onActivated: (urls: string[], renderKey: string) => void;
}) {
  const [items, setItems] = useState<Checkpoint[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftLabel, setDraftLabel] = useState("");
  // A rename commits on blur AND on submit; without this the two fire back to
  // back on web and the second one PATCHes a label that is already saved.
  const committedRef = useRef(false);

  useEffect(() => {
    if (!sessionId) return;
    let alive = true;
    (async () => {
      try {
        const row = await getSession(sessionId);
        let list: Checkpoint[] = Array.isArray(row?.checkpoints)
          ? row.checkpoints
          : [];
        let active: string | null = row?.active_checkpoint ?? null;

        // Sessions that predate the feature hold a render and the config that
        // produced it but no checkpoint, so the next regeneration would destroy
        // the pair one last time. Seed here: this is the last moment the two are
        // still known to belong together — one tweak in the configurator breaks
        // the pairing with nothing to detect it by. Idempotent server-side.
        const hasRenders =
          !!row?.render_url ||
          (Array.isArray(row?.render_urls) && row.render_urls.length > 0);
        if (list.length === 0 && hasRenders) {
          const seeded = await createCheckpoint(sessionId);
          list = seeded.checkpoints ?? [];
          active = seeded.active_checkpoint ?? null;
        }
        if (!alive) return;
        setItems(list);
        setActiveId(active ?? list[list.length - 1]?.id ?? null);
      } catch (e) {
        // Never block the render behind its own history. An un-migrated column
        // or a dropped request just means no strip.
        console.warn("Could not load checkpoints:", e);
      }
    })();
    return () => {
      alive = false;
    };
  }, [sessionId]);

  const switchTo = (cp: Checkpoint) => {
    if (cp.id === activeId || busyId) return;
    confirmLeave(
      `Switch to ${cp.label}? This brings back its design, its configuration and its price. Any configuration changes you've made since the current render and haven't generated will be replaced.`,
      async () => {
        setBusyId(cp.id);
        try {
          const res = await activateCheckpoint(sessionId, cp.id);
          setActiveId(res.active_checkpoint);
          if (Array.isArray(res.checkpoints) && res.checkpoints.length) {
            setItems(res.checkpoints);
          }
          onActivated(res.render_urls ?? [], cp.render_key ?? "");
        } catch (e: any) {
          console.warn("Could not switch checkpoint:", e);
          alert(
            `Could not switch to ${cp.label}: ${e?.message ?? "Unknown error"}`,
          );
        } finally {
          setBusyId(null);
        }
      },
      { title: "Switch design?", confirmText: "Switch" },
    );
  };

  const startRename = (cp: Checkpoint) => {
    committedRef.current = false;
    setDraftLabel(cp.label);
    setEditingId(cp.id);
  };

  const commitRename = async (cp: Checkpoint) => {
    if (committedRef.current) return;
    committedRef.current = true;
    const label = draftLabel.trim();
    setEditingId(null);
    if (!label || label === cp.label) return;
    // Optimistic: a rename is cosmetic, and a failed one that silently reverts
    // reads as the app ignoring you.
    setItems((prev) =>
      prev.map((c) => (c.id === cp.id ? { ...c, label } : c)),
    );
    try {
      await renameCheckpoint(sessionId, cp.id, label);
    } catch (e) {
      console.warn("Could not rename checkpoint:", e);
      setItems((prev) =>
        prev.map((c) => (c.id === cp.id ? { ...c, label: cp.label } : c)),
      );
    }
  };

  if (items.length < 2) return null;

  const timeOf = (iso: string) => {
    // Formatted in the VIEWER's timezone — the stored timestamp is UTC and the
    // server's clock is not the rep's.
    const d = new Date(iso);
    return isNaN(d.getTime())
      ? ""
      : d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Icon name="layers" size="xs" color={Colors.text.tertiary} />
        <Text style={styles.headText}>SAVED DESIGNS</Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {items.map((cp) => {
          const isActive = cp.id === activeId;
          const isEditing = cp.id === editingId;
          return (
            <View
              key={cp.id}
              style={[styles.chip, isActive && styles.chipActive]}
            >
              <Pressable
                onPress={() => switchTo(cp)}
                disabled={isActive || !!busyId || isEditing}
                accessibilityRole="button"
                accessibilityLabel={`Switch to ${cp.label}`}
                style={styles.chipMain}
              >
                {isEditing ? (
                  <TextInput
                    style={[styles.chipLabel, styles.chipInput]}
                    value={draftLabel}
                    onChangeText={setDraftLabel}
                    onBlur={() => commitRename(cp)}
                    onSubmitEditing={() => commitRename(cp)}
                    autoFocus
                    selectTextOnFocus
                    maxLength={60}
                    returnKeyType="done"
                  />
                ) : (
                  <Text
                    style={[
                      styles.chipLabel,
                      isActive && styles.chipLabelActive,
                    ]}
                    numberOfLines={1}
                  >
                    {cp.label}
                  </Text>
                )}
                <Text style={styles.chipMeta} numberOfLines={1}>
                  {cp.total_price
                    ? `$${Number(cp.total_price).toLocaleString()}`
                    : "No price"}
                  {cp.created_at ? ` · ${timeOf(cp.created_at)}` : ""}
                </Text>
              </Pressable>
              {busyId === cp.id ? (
                <ActivityIndicator size="small" color={Colors.primary} />
              ) : isEditing ? null : (
                <Pressable
                  onPress={() => startRename(cp)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Rename ${cp.label}`}
                >
                  <Icon
                    name="edit-2"
                    size="xs"
                    color={isActive ? Colors.primary : Colors.text.tertiary}
                  />
                </Pressable>
              )}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: Colors.surface,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
    paddingTop: Space.md,
    paddingBottom: Space.sm,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: Space.lg,
    paddingBottom: Space.sm,
  },
  headText: {
    fontSize: FontSize.micro,
    fontWeight: "700",
    letterSpacing: 1.2,
    color: Colors.text.tertiary,
  },
  row: { paddingHorizontal: Space.lg, gap: Space.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    borderWidth: Hairline.base,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    backgroundColor: Colors.background,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    minWidth: 132,
  },
  chipActive: {
    borderWidth: Hairline.thick,
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
  chipMain: { flex: 1, gap: 1 },
  chipLabel: {
    fontSize: FontSize.body,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  chipLabelActive: { color: Colors.primary },
  chipInput: {
    borderBottomWidth: Hairline.thick,
    borderBottomColor: Colors.primary,
    paddingVertical: 0,
    minWidth: 96,
  },
  chipMeta: {
    ...Numeric,
    fontSize: FontSize.tiny,
    color: Colors.text.secondary,
  },
});
