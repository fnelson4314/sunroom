import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Column } from "@/components/ui/Layout";
import { Brand } from "@/constants/Brand";
import { promptDemoToggle } from "@/utils/demoMode";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, LineHeight, leading } from "@/constants/Typography";
import { useAuth } from "@/contexts/Auth";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

/**
 * Sign in. Invite-only by design: accounts are created in the Supabase
 * dashboard, so there is no signup form and no "create account" link to grow
 * one by accident.
 *
 * Rendered by the gate in _layout.tsx, never navigated to — so there is no way
 * to reach the app around it, and nothing to sign out *to*.
 */
export default function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmit = email.trim().length > 0 && password.length > 0 && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      // No navigation: the gate re-renders into the app as soon as the session
      // lands. Routing here as well would race it.
    } catch (e: any) {
      // Supabase answers "Invalid login credentials" for both a wrong password
      // and an address with no account, and that is the right amount to say —
      // distinguishing them tells an outsider which addresses are real.
      setError(e?.message ?? "Could not sign in. Check your email and password.");
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll}>
        <Column style={styles.card}>
          <View style={styles.brand}>
            {/* Press and hold: the hidden demo switch (utils/demoMode). */}
            <Pressable onLongPress={promptDemoToggle} delayLongPress={1500}>
              <Text style={[styles.company, { userSelect: "none" } as any]}>{Brand.company}</Text>
            </Pressable>
            <View style={styles.stripe} />
            <Text style={styles.tagline}>SUNROOM DESIGNER</Text>
          </View>

          <Text style={styles.heading}>Sign in</Text>
          <Text style={styles.sub}>
            Use the email address your account was created with.
          </Text>

          <Text style={styles.label}>Email</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={Colors.text.tertiary}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="username"
            autoComplete="email"
            editable={!busy}
            onSubmitEditing={submit}
          />

          <Text style={styles.label}>Password</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder="••••••••"
            placeholderTextColor={Colors.text.tertiary}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="password"
            autoComplete="current-password"
            editable={!busy}
            onSubmitEditing={submit}
            returnKeyType="go"
          />

          {error ? (
            <View style={styles.errorBox}>
              <Icon name="alert-circle" size="sm" color={Colors.status.failed} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <Button
            label={busy ? "Signing in…" : "Sign in"}
            size="lg"
            fill
            disabled={!canSubmit}
            onPress={submit}
          />

          <Text style={styles.footnote}>
            Accounts are created by your administrator. If you can't get in, ask
            them to reset your password.
          </Text>
        </Column>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  scroll: {
    flexGrow: 1,
    justifyContent: "center",
    padding: Space.lg,
  },
  card: {
    gap: Space.sm,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: Hairline.thin,
    borderColor: Colors.border,
    padding: Space.xl,
    maxWidth: 420,
    width: "100%",
    alignSelf: "center",
  },
  brand: { alignItems: "center", gap: Space.sm, marginBottom: Space.lg },
  company: {
    fontSize: FontSize.title,
    fontWeight: "800",
    letterSpacing: 3,
    color: Colors.primary,
  },
  // The one place red is spent on this screen — same role as the quote header's.
  stripe: {
    width: 48,
    height: 3,
    borderRadius: 2,
    backgroundColor: Colors.accent,
  },
  tagline: {
    fontSize: FontSize.micro,
    fontWeight: "700",
    letterSpacing: 1.6,
    color: Colors.text.tertiary,
  },
  heading: {
    fontSize: FontSize.heading,
    fontWeight: "700",
    color: Colors.text.primary,
  },
  sub: {
    fontSize: FontSize.body,
    color: Colors.text.secondary,
    marginBottom: Space.md,
  },
  label: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.secondary,
    marginTop: Space.sm,
  },
  input: {
    borderWidth: Hairline.thick,
    borderColor: Colors.border,
    borderRadius: Radius.sm,
    backgroundColor: Colors.background,
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    fontSize: FontSize.callout,
    color: Colors.text.primary,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    backgroundColor: Colors.accentTint,
    borderRadius: Radius.sm,
    padding: Space.md,
    marginTop: Space.md,
  },
  errorText: {
    flex: 1,
    fontSize: FontSize.body,
    color: Colors.status.failed,
    lineHeight: leading(FontSize.body, LineHeight.body),
  },
  footnote: {
    fontSize: FontSize.tiny,
    color: Colors.text.tertiary,
    textAlign: "center",
    lineHeight: leading(FontSize.tiny, LineHeight.body),
    marginTop: Space.md,
  },
});
