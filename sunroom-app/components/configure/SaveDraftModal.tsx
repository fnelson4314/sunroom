import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Shadow, Space } from "@/constants/Theme";
import { FontSize, LineHeight, leading } from "@/constants/Typography";
import { useEffect, useState } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

interface SaveDraftModalProps {
  visible: boolean;
  initialName: string;
  isSaving: boolean;
  onSave: (name: string) => void;
  onCancel: () => void;
}

export default function SaveDraftModal({
  visible,
  initialName,
  isSaving,
  onSave,
  onCancel,
}: SaveDraftModalProps) {
  const [name, setName] = useState(initialName);
  const [focused, setFocused] = useState(false);

  // Sync when modal opens with a new initialName
  useEffect(() => {
    if (visible) setName(initialName);
  }, [visible, initialName]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => { if (!isSaving) onCancel(); }}
    >
      <Pressable style={styles.backdrop} onPress={() => { if (!isSaving) onCancel(); }} disabled={isSaving} accessibilityLabel="Dismiss" />

      <View style={styles.centerWrap} pointerEvents="box-none">
        <View style={styles.card}>
          <View style={styles.head}>
            <View style={styles.badge}>
              <Icon name="bookmark" size="md" color={Colors.primary} />
            </View>
            <View style={styles.headText}>
              <Text style={styles.title}>Save configuration</Text>
              <Text style={styles.sub}>
                Give this configuration a name so you can find it later.
              </Text>
            </View>
          </View>

          <TextInput
            style={[styles.input, focused && styles.inputFocused]}
            value={name}
            editable={!isSaving}
            accessibilityLabel="Configuration name"
            onChangeText={setName}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder="e.g. Smith Residence, 3-season gable"
            placeholderTextColor={Colors.text.tertiary}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={() => { if (!isSaving && name.trim()) onSave(name.trim()); }}
          />

          <View style={styles.buttons}>
            <Button
              label="Cancel"
              variant="secondary"
              onPress={onCancel}
              disabled={isSaving}
              fill
            />
            <Button
              label="Save & exit"
              icon="check"
              onPress={() => { if (!isSaving && name.trim()) onSave(name.trim()); }}
              disabled={!name.trim()}
              loading={isSaving}
              style={styles.saveBtn}
            />
          </View>
          {isSaving && <Text accessibilityLiveRegion="polite" style={styles.sub}>Saving your configuration…</Text>}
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
  // Flex-centered instead of a fixed-pixel translate, so the card stays
  // centered at any viewport size instead of assuming an exact 400x240 card.
  centerWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Space.xl,
  },
  card: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: Space.xl,
    gap: Space.lg,
    ...Shadow.modal,
  },
  head: { flexDirection: "row", gap: Space.md, alignItems: "flex-start" },
  badge: {
    width: 36,
    height: 36,
    borderRadius: Radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.primaryTint,
  },
  headText: { flex: 1, gap: Space.xs },
  title: {
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  sub: {
    fontSize: FontSize.small,
    color: Colors.text.secondary,
    lineHeight: leading(FontSize.small, LineHeight.body),
  },
  input: {
    backgroundColor: Colors.background,
    borderRadius: Radius.sm,
    borderWidth: Hairline.thick,
    borderColor: Colors.border,
    padding: Space.md,
    fontSize: FontSize.callout,
    color: Colors.text.primary,
  },
  // Focus uses the same tint + border recipe as a selected chip, so every
  // control in the app signals "active" the same way.
  inputFocused: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryTint,
  },
  buttons: { flexDirection: "row", gap: Space.md },
  saveBtn: { flex: 2 },
});
