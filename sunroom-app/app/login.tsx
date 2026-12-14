import { useSafeAreaInsets } from "react-native-safe-area-context";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { Column } from "@/components/ui/Layout";
import { Brand } from "@/constants/Brand";
import { promptDemoToggle } from "@/utils/demoMode";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Space } from "@/constants/Theme";
import { FontSize, LineHeight, leading } from "@/constants/Typography";
import { useAuth } from "@/contexts/Auth";
import { RoofStudio } from "@/components/ui/Pictogram";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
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
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const wide = width >= 820;
  // The wordmark is sized to the panel it sits in: at 56px "CHAMPION" is
  // wider than the 44% panel on a portrait tablet and broke onto two lines.
  // About 5.6 ems of extra-bold italic capitals in Apple's font (222.5 at
  // 40pt), plus the 2.5 tracking after each of its 8 letters, which does not
  // grow with the size: sized as if it did not exist, the word came out ~20
  // wider than its panel and ended in "…" on every iPad and iPhone held
  // sideways (sweep, 2026-12-14). Inside the panel's own padding; an iPhone
  // held sideways also gives up its notch side (insets.left).
  const panelW = Math.min(560, width * 0.44) - Space.xxxl * 2 - insets.left;
  const markSize = wide ? Math.max(24, Math.min(56, Math.floor((panelW - 2.5 * 8) / 5.7))) : undefined;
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

  // 2026-10 redesign: the brand gets a panel of its own, in the brand blue of the
  // app bar with the wordmark and a line drawing of what this app makes,
  // beside the form on a tablet or above it on a phone. It used to be one
  // white card in the middle of grey, which is the login every template has.
  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View style={[styles.split, wide && styles.splitWide]}>
        <View
          style={[
            styles.brandPanel,
            wide && styles.brandPanelWide,
            // Clear the status bar (and the notch side, held sideways).
            { paddingTop: Space.xxxl + insets.top, paddingLeft: (wide ? Space.xxxl : Space.xl) + insets.left },
          ]}
        >
          {/* Press and hold: the hidden demo switch (utils/demoMode). */}
          <Pressable onLongPress={promptDemoToggle} delayLongPress={1500}>
            <Text
              numberOfLines={1}
              // A logo, not text: it keeps its size at any text size.
              allowFontScaling={false}
              style={[
                styles.company,
                markSize ? { fontSize: markSize } : null,
                { userSelect: "none" } as any,
              ]}
            >
              {Brand.company}
            </Text>
          </Pressable>
          <View style={styles.stripe} />
          <Text style={styles.tagline}>Sunroom designer</Text>
          {wide ? (
            <View style={styles.art}>
              <RoofStudio width={300} onDark />
            </View>
          ) : null}
        </View>

        <ScrollView
          style={styles.formScroll}
          contentContainerStyle={[
            styles.scroll,
            wide && styles.scrollWide,
            // Added to the padding, not in place of it: as `paddingRight:
            // insets.right` it wiped the right padding (0 on an upright phone)
            // and the fields ran to the screen's edge (simulator, 2026-12-14).
            { paddingBottom: Space.xl + insets.bottom, paddingRight: Space.xl + insets.right },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <Column style={styles.card}>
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
            style={styles.submit}
          />

          <Text style={styles.footnote}>
            Accounts are created by your administrator. If you can't get in, ask
            them to reset your password.
          </Text>
          </Column>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.surface },
  split: { flex: 1 },
  splitWide: { flexDirection: "row" },
  brandPanel: {
    backgroundColor: Colors.chrome,
    paddingHorizontal: Space.xl,
    paddingTop: Space.xxxl,
    paddingBottom: Space.xl,
    gap: Space.sm,
  },
  brandPanelWide: {
    width: "44%",
    maxWidth: 560,
    justifyContent: "center",
    paddingHorizontal: Space.xxxl,
  },
  company: {
    fontSize: FontSize.display,
    fontWeight: "800",
    fontStyle: "italic",
    letterSpacing: 2.5,
    color: Colors.white,
  },
  // The one place red is spent on this screen: the same slanted rule the app
  // bar's wordmark carries.
  stripe: {
    width: 56,
    height: 4,
    backgroundColor: Colors.accent,
    transform: [{ skewX: "-20deg" }],
  },
  tagline: {
    fontSize: FontSize.label,
    fontWeight: "500",
    color: "rgba(255,255,255,0.78)",
    marginTop: Space.sm,
  },
  art: { marginTop: Space.xxxl, opacity: 0.9 },
  formScroll: { flex: 1 },
  scroll: {
    flexGrow: 1,
    padding: Space.xl,
  },
  scrollWide: { justifyContent: "center" },
  card: {
    gap: Space.sm,
    maxWidth: 400,
    width: "100%",
    alignSelf: "center",
  },
  heading: {
    fontSize: FontSize.title,
    fontWeight: "700",
    color: Colors.text.primary,
    letterSpacing: -0.3,
  },
  sub: {
    fontSize: FontSize.body,
    color: Colors.text.secondary,
    marginBottom: Space.md,
  },
  label: {
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.primary,
    marginTop: Space.sm,
  },
  input: {
    borderWidth: Hairline.base,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.sm,
    backgroundColor: Colors.surface,
    paddingHorizontal: Space.md,
    paddingVertical: 13,
    fontSize: FontSize.callout,
    color: Colors.text.primary,
  },
  submit: { marginTop: Space.lg },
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
    fontSize: FontSize.small,
    color: Colors.text.tertiary,
    lineHeight: leading(FontSize.small, LineHeight.body),
    marginTop: Space.lg,
  },
});
