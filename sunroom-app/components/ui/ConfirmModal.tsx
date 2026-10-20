import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Radius, Shadow, Space } from "@/constants/Theme";
import { FontSize, LineHeight, leading } from "@/constants/Typography";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

type Props = {
  visible: boolean;
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  /** null hides the cancel button entirely, making this a one-button notice. */
  cancelLabel?: string | null;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /**
   * An optional THIRD action, drawn as the main button across the top with
   * cancel and confirm side by side beneath it. The Home button's "Save &
   * exit" on a never-saved design (user, 2026-10-08): three buttons in one
   * row truncate at this card's width, and the way to keep the work should be
   * the obvious one.
   */
  altLabel?: string | null;
  onAlt?: () => void;
};

// The shared RN-Modal shell for rich confirm dialogs (more than a yes/no
// string, so utils/confirm.ts's Alert/window.confirm wrapper doesn't fit).
// Previously each screen hand-rolled its own scrim+card overlay.
export default function ConfirmModal({
  visible,
  title,
  body,
  confirmLabel,
  cancelLabel = "Cancel",
  destructive,
  onConfirm,
  onCancel,
  altLabel,
  onAlt,
}: Props) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel="Dismiss" />
      <View style={styles.centerWrap} pointerEvents="box-none">
        <View style={styles.card}>
          <View style={styles.head}>
            {/* A destructive dialog leads with the danger mark so the stakes
                land before the text does. */}
            {destructive ? (
              <View style={styles.warnBadge}>
                <Icon name="alert-triangle" size="md" color={Colors.accent} />
              </View>
            ) : null}
            <Text style={styles.title}>{title}</Text>
          </View>
          {typeof body === "string" ? <Text style={styles.body}>{body}</Text> : body}
          {altLabel && onAlt ? (
            <Button label={altLabel} variant="primary" onPress={onAlt} fill />
          ) : null}
          {/* With a third action all three STACK, full width, cancel last: side
              by side the two lower ones get ~13 characters each, and "Discard
              changes & go home" is the label the rep needs to read whole. */}
          <View style={[styles.buttons, altLabel && onAlt ? styles.buttonsUnderAlt : null]}>
            {cancelLabel === null || (altLabel && onAlt) ? null : (
              <Button label={cancelLabel} variant="secondary" onPress={onCancel} fill />
            )}
            <Button
              label={confirmLabel}
              variant={destructive ? "danger" : "primary"}
              onPress={onConfirm}
              fill
            />
            {cancelLabel !== null && altLabel && onAlt ? (
              <Button label={cancelLabel} variant="secondary" onPress={onCancel} fill />
            ) : null}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(11,27,51,0.55)",
  },
  centerWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Space.xl,
  },
  card: {
    width: "100%",
    maxWidth: 380,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: Space.xl,
    gap: Space.md,
    ...Shadow.modal,
  },
  head: { flexDirection: "row", alignItems: "center", gap: Space.md },
  warnBadge: {
    width: 36,
    height: 36,
    borderRadius: Radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.accentTint,
  },
  title: {
    flex: 1,
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  body: {
    fontSize: FontSize.callout,
    color: Colors.text.secondary,
    lineHeight: leading(FontSize.callout, LineHeight.body),
  },
  buttons: { flexDirection: "row", gap: Space.md, marginTop: Space.xs },
  buttonsUnderAlt: { marginTop: 0, flexDirection: "column" },
});
