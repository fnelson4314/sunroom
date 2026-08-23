import ExitToHome from "@/components/ExitToHome";
import { Colors } from "@/constants/Colors";
import { DesignSessionProvider } from "@/contexts/DesignSession";
import { Stack } from "expo-router";

export default function RootLayout() {
  return (
    <DesignSessionProvider>
      <Stack
        screenOptions={{
          headerStyle: {
            backgroundColor: Colors.background,
          },
          headerTintColor: Colors.text.primary,
          headerShadowVisible: false,
          headerTitleAlign: "center",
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
            have a back arrow, and ExitToHome's "you'll lose your progress"
            warning would be nonsense there. */}
        <Stack.Screen
          name="camera"
          options={{ title: "Take Photo", headerRight: () => <ExitToHome /> }}
        />
        <Stack.Screen
          name="configure"
          options={{
            title: "Configure",
            headerLeft: () => null,
            headerRight: () => <ExitToHome />,
          }}
        />
        {/* Preview keeps its back arrow on purpose: going back returns to the
            still-mounted configurator with all state intact. */}
        <Stack.Screen
          name="preview"
          options={{ title: "Preview", headerRight: () => <ExitToHome /> }}
        />
        <Stack.Screen
          name="generate"
          options={{
            title: "Generating",
            headerLeft: () => null,
            headerRight: () => <ExitToHome />,
          }}
        />
        <Stack.Screen
          name="editor"
          options={{
            title: "Design Editor",
            headerLeft: () => null,
            headerRight: () => <ExitToHome />,
          }}
        />
        <Stack.Screen
          name="quote"
          options={{ title: "Quote", headerRight: () => <ExitToHome /> }}
        />
        <Stack.Screen name="session/[id]" options={{ title: "Session" }} />
        <Stack.Screen name="+not-found" />
      </Stack>
    </DesignSessionProvider>
  );
}
