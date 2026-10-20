import Button from "@/components/ui/Button";
import Segmented from "@/components/ui/Segmented";
import { IS_DEMO } from "@/constants/Brand";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Shadow, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { type FeedbackKind, submitFeedback } from "@/services/api";
import { notice } from "@/utils/confirm";
import { router } from "expo-router";
import { useState } from "react";
import {
  Dimensions,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

/**
 * A rep reports a bug, asks for a change to something that exists, or
 * suggests something new (user, 2026-10-14). Their email is NOT asked for:
 * the server takes it from the sign-in. The design picker is there because a
 * bug report without the design it happened on is the one we cannot
 * reproduce; it lists the rep's most recent designs, newest first.
 */
const KINDS = [
  { key: "bug", label: "Bug" },
  { key: "change", label: "Change" },
  { key: "feature", label: "New feature" },
] as const;

const HINT: Record<FeedbackKind, string> = {
  bug: "What happened, and what did you expect? Which screen were you on?",
  change: "Which part of the app, and how should it work instead?",
  feature: "What would you like the app to do, and when would you use it?",
};

/** What helps reproduce a bug without asking the rep. Never a photo or price. */
function appContext(): Record<string, unknown> {
  const { width, height } = Dimensions.get("window");
  const web = Platform.OS === "web" && typeof document !== "undefined";
  return {
    platform: Platform.OS,
    viewport: `${Math.round(width)}x${Math.round(height)}`,
    demo: IS_DEMO,
    ...(web
      ? {
          userAgent: navigator.userAgent,
          build:
            Array.from(document.scripts)
              .map((s) => s.src.match(/entry-([0-9a-f]+)\.js/)?.[1])
              .find(Boolean) ?? null,
        }
      : {}),
  };
}

export default function FeedbackSheet({
  visible,
  onClose,
  recent,
  isAdmin,
}: {
  visible: boolean;
  onClose: () => void;
  /** The rep's latest designs, newest first. */
  recent: { id: string; label: string }[];
  isAdmin: boolean;
}) {
  const [kind, setKind] = useState<FeedbackKind>("bug");
  const [text, setText] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (sending || text.trim().length < 3) return;
    setSending(true);
    try {
      await submitFeedback({
        kind,
        description: text.trim(),
        session_id: sessionId,
        context: appContext(),
      });
      setText("");
      setSessionId(null);
      onClose();
      notice("Thanks. It's been sent and will be reviewed.", "Feedback sent");
    } catch (e: any) {
      notice(e?.message || "Couldn't send. Check your connection and try again.", "Not sent");
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, Shadow.lift]} onPress={() => {}}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            <Text style={styles.title}>Send feedback</Text>
            <Segmented options={KINDS} value={kind} onChange={setKind} />
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={setText}
              placeholder={HINT[kind]}
              placeholderTextColor={Colors.text.tertiary}
              multiline
              maxLength={4000}
              accessibilityLabel="Describe it"
            />
            {recent.length > 0 ? (
              <>
                <Text style={styles.label}>Which design was it on? (optional)</Text>
                <View style={styles.chips}>
                  {[{ id: null as string | null, label: "None" }, ...recent].map((r) => {
                    const on = r.id === sessionId;
                    return (
                      <Pressable
                        key={r.id ?? "none"}
                        onPress={() => setSessionId(r.id)}
                        style={[styles.chip, on && styles.chipOn]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>
                          {r.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}
            <Text style={styles.meta}>
              Your email is sent with it so we can follow up.
            </Text>
            <View style={styles.buttons}>
              {isAdmin ? (
                <Button
                  label="Review all"
                  icon="inbox"
                  variant="ghost"
                  onPress={() => {
                    onClose();
                    // Typed routes regenerate on the next dev start; the file exists.
                    router.push("/feedback" as any);
                  }}
                />
              ) : null}
              <View style={{ flex: 1 }} />
              <Button label="Cancel" variant="secondary" onPress={onClose} />
              <Button
                label="Send"
                icon="send"
                onPress={send}
                loading={sending}
                disabled={text.trim().length < 3}
              />
            </View>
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
    paddingTop: 72,
    paddingHorizontal: Space.md,
  },
  sheet: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "85%",
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
  },
  body: { padding: Space.lg, gap: Space.md },
  title: { fontSize: FontSize.subhead, fontWeight: "700", color: Colors.text.primary },
  input: {
    minHeight: 140,
    borderWidth: Hairline.base,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.md,
    padding: Space.md,
    fontSize: FontSize.body,
    color: Colors.text.primary,
    textAlignVertical: "top",
  },
  label: { fontSize: FontSize.small, fontWeight: "600", color: Colors.text.secondary },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: Space.sm },
  chip: {
    maxWidth: 220,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: Hairline.base,
    borderColor: Colors.borderStrong,
  },
  chipOn: { backgroundColor: Colors.primaryTint, borderColor: Colors.primary },
  chipText: { fontSize: FontSize.small, color: Colors.text.primary },
  chipTextOn: { fontWeight: "700", color: Colors.primary },
  meta: { fontSize: FontSize.small, color: Colors.text.tertiary },
  buttons: { flexDirection: "row", alignItems: "center", gap: Space.sm, flexWrap: "wrap" },
});
