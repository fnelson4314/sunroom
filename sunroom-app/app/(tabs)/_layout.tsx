import AppHeader from "@/components/AppHeader";
import ScreenFrame from "@/components/ScreenFrame";
import { Stack } from "expo-router";

// This group has a single screen (the home session list), so a Tabs navigator
// just rendered a lone, non-functional "Home" tab with a placeholder chevron at
// the bottom. A Stack gives the same top "Home" header with no dead tab bar.
export default function TabLayout() {
  return (
    <Stack
      // Home clears the home bar and the notch side like every other screen.
      screenLayout={({ children, route }) => <ScreenFrame name={route.name}>{children}</ScreenFrame>}
      screenOptions={{
        header: (props) => <AppHeader {...props} />,
      }}
    >
      {/* NEVER a back arrow on home (user, 2026-10-30). A nested stack's
          header inherits "back" from the root stack, so whenever a route sits
          under home (a reload onto /configure, then Home, which REPLACES it
          with home) the arrow appeared and led back into the old design. */}
      <Stack.Screen name="index" options={{ title: "Home", headerLeft: () => null }} />
    </Stack>
  );
}
