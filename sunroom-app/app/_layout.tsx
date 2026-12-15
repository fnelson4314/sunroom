import AppHeader from "@/components/AppHeader";
import DialogHost from "@/components/DialogHost";
import ExitToHome, { type FlowScreen } from "@/components/ExitToHome";
import LivePresence from "@/components/LivePresence";
import MessagePush from "@/components/MessagePush";
import NotificationBell from "@/components/NotificationBell";
import WatchBar from "@/components/WatchBar";
import ScreenFrame from "@/components/ScreenFrame";
import { PhotosButton } from "@/components/PhotosSheet";
import { Colors } from "@/constants/Colors";
import { AuthProvider, useAuth, useSignedIn } from "@/contexts/Auth";
import { DesignSessionProvider } from "@/contexts/DesignSession";
import LoginScreen from "@/app/login";
import { initObservability } from "@/services/observability";
import { installAppFonts } from "@/utils/appFonts";
import { installWebStyles } from "@/utils/webStyles";
import { flushQueue } from "@/services/offlineQueue";
import { Stack } from "expo-router";
import { useIsPhone } from "@/hooks/useIsPhone";
import { useUpdateCheck } from "@/hooks/useAppUpdate";
import { useEffect, useState } from "react";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import { fakeInsets } from "@/utils/devInsets";
import { ActivityIndicator, AppState, Platform, View } from "react-native";
import { watchReadOnly } from "@/services/watchMode";

/**
 * The gate. Renders the login screen INSTEAD of the navigator rather than
 * redirecting to it, so there is no route to the app to slip past and no
 * half-second of the real UI showing before the redirect lands.
 *
 * With auth off (AUTH_ENABLED=false on the backend) `useSignedIn` is always
 * true and this is a pass-through — no login screen, nothing to sign into,
 * exactly today's behaviour.
 */
function AuthGate({ children }: { children: React.ReactNode }) {
  const { loading } = useAuth();
  const signedIn = useSignedIn();

  // Held blank until the backend has said whether it wants a login. Rendering
  // the app first and the login screen a moment later would flash the whole UI
  // at someone who has not signed in.
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center",
                     backgroundColor: Colors.background }}>
        <ActivityIndicator size="large" color={Colors.primary} />
      </View>
    );
  }
  if (!signedIn) return <LoginScreen />;
  return <>{children}</>;
}

// At module scope, before React renders anything. An error thrown while the
// providers mount is exactly the "white screen and no idea why" case this
// exists for, and an init inside a component would be too late to catch it.
// No-ops on native and whenever EXPO_PUBLIC_SENTRY_DSN is unset.
initObservability();
// Before the first paint for the same reason: text laid out in the fallback
// face and then re-flowed in Barlow is a visible jump. Web only (no-op native).
installAppFonts();
installWebStyles();

// Every flow screen's right-hand tools: this design's photos, the manager
// chat bell, and the way home (user, 2026-10-15).
// On a phone the screens with the step menu (FlowNav) carry Photos in that
// menu instead: four controls do not fit a phone's bar beside it.
function FlowTools({ screen }: { screen: FlowScreen }) {
  const phone = useIsPhone();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      {!(phone && screen !== "preview") && <PhotosButton />}
      <NotificationBell />
      <ExitToHome screen={screen} />
    </View>
  );
}
const flowTools = (screen: FlowScreen) => () => <FlowTools screen={screen} />;

export default function RootLayout() {
  // Web layout checks only (utils/devInsets): null everywhere else.
  const [fake] = useState(fakeInsets);
  const app = (
    <AuthProvider>
      <AuthGate>
        <RootNavigator />
      </AuthGate>
      {/* Outside the gate and above the navigator: a dialog has to outlive the
          screen that opened it, since confirming is usually what navigates. */}
      <DialogHost />
    </AuthProvider>
  );
  return fake ? (
    <SafeAreaInsetsContext.Provider value={fake}>{app}</SafeAreaInsetsContext.Provider>
  ) : (
    app
  );
}

function RootNavigator() {
  // A published update is asked for on every return to the app, not only at
  // a cold start (hooks/useAppUpdate); the home screen offers the restart.
  useUpdateCheck();
  // Drain the offline draft queue whenever there is a plausible reason to think
  // the network came back: app launch, returning from the background, the
  // browser's own online event, and a slow heartbeat for the case where none of
  // those fire (the rep never leaves the app, signal returns silently).
  //
  // Lives HERE, inside the gate, so it only ever runs signed in - a flush
  // against a login screen would 401 every entry.
  useEffect(() => {
    const run = () => {
      flushQueue().catch((e) => console.warn("Offline sync failed:", e));
    };
    run();
    const sub = AppState.addEventListener("change", (next) => {
      if (next === "active") run();
    });
    const beat = setInterval(run, 60_000);
    const g: any = globalThis;
    if (Platform.OS === "web") g.addEventListener?.("online", run);
    return () => {
      sub.remove();
      clearInterval(beat);
      if (Platform.OS === "web") g.removeEventListener?.("online", run);
    };
  }, []);

  return (
    <DesignSessionProvider>
      <LivePresence />
      {/* Message notifications: register this device, open a tapped one. */}
      <MessagePush />
      {/* A watching manager's bar sits above the REAL flow screens (2026-10-17). */}
      <WatchBar />
      <Stack
        // Every screen BODY is marked, so watch mode's read-only guard
        // (services/watchMode) can swallow presses there and nowhere else:
        // headers, dialogs and the chat stay usable.
        screenLayout={({ children, route }) => (
          <View
            style={{ flex: 1 }}
            {...({ dataSet: { watchGuard: "1" } } as any)}
            // Native has no document listeners: claim the touch before any
            // child while read-only. Start only, so native scrolling still works.
            onStartShouldSetResponderCapture={Platform.OS === "web" ? undefined : () => watchReadOnly()}
          >
            {route.name === "(tabs)" || route.name === "login" ? (
              children
            ) : route.name === "ar-capture" ? (
              <ScreenFrame name={route.name} bleed>{children}</ScreenFrame>
            ) : (
              <ScreenFrame name={route.name}>{children}</ScreenFrame>
            )}
          </View>
        )}
        screenOptions={{
          // One app bar for every screen; it renders the same
          // headerLeft/headerTitle/headerRight options the screens set.
          header: (props) => <AppHeader {...props} />,
          contentStyle: {
            backgroundColor: Colors.background,
          },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        {/* Every FLOW screen carries the same visible way out (user 2026-08-23).
            It goes here rather than in each screen because the screens set their
            own headerTitle/headerLeft via navigation.setOptions, and those merge
            per-key — headerRight set here survives. Deliberately NOT applied to
            session/[id] or +not-found: those are reached FROM home and already
            have a back arrow, and ExitToHome's leave warning would be
            nonsense there. Each screen names itself: what leaving costs
            differs by screen (see leaveCopy in ExitToHome). */}
        <Stack.Screen
          name="camera"
          options={{ title: "Take Photo", headerRight: flowTools("camera") }}
        />
        {/* The photo step on an ARKit iPhone or iPad (camera.tsx sends it here). */}
        <Stack.Screen
          name="ar-capture"
          options={{ title: "Measure with AR", headerRight: flowTools("camera") }}
        />
        <Stack.Screen
          name="configure"
          options={{
            title: "Configure",
            headerLeft: () => null,
            headerRight: flowTools("configure"),
          }}
        />
        {/* Preview keeps its back arrow on purpose: going back returns to the
            still-mounted configurator with all state intact. */}
        <Stack.Screen
          name="preview"
          options={{ title: "Preview", headerRight: flowTools("preview") }}
        />
        <Stack.Screen
          name="generate"
          options={{
            title: "Generating",
            headerLeft: () => null,
            headerRight: flowTools("generate"),
          }}
        />
        <Stack.Screen
          name="editor"
          options={{
            title: "Design Editor",
            headerLeft: () => null,
            headerRight: flowTools("editor"),
          }}
        />
        <Stack.Screen
          name="quote"
          options={{ title: "Quote", headerRight: flowTools("quote") }}
        />
        <Stack.Screen
          name="session/[id]"
          options={{ title: "Session", headerRight: () => <NotificationBell sessionId={null} /> }}
        />
        <Stack.Screen name="watch/[id]" options={{ title: "Watching" }} />
        <Stack.Screen name="admin" options={{ title: "Team stats" }} />
        <Stack.Screen name="messages" options={{ title: "Messages" }} />
        <Stack.Screen name="feedback" options={{ title: "Feedback" }} />
        {/* Rendered by AuthGate, never navigated to. Declared here only so
            expo-router does not warn about an undeclared route file. */}
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="+not-found" />
      </Stack>
    </DesignSessionProvider>
  );
}
