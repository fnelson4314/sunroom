import { watchTarget } from "@/components/WatchBar";
import { Colors } from "@/constants/Colors";
import { Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { useDesignSession } from "@/contexts/DesignSession";
import { watchSession } from "@/services/api";
import { startWatch } from "@/services/watchMode";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

/**
 * WHERE WATCHING STARTS, and nothing more (user, 2026-10-17: "no reason to
 * have its own custom layout for the watching. It should be the exact same
 * layout"). It used to be a mirror screen of its own, with a points photo
 * that looked nothing like the camera. Now it loads the rep's row, points
 * this device's design session at it, switches on watch mode
 * (services/watchMode) and replaces itself with the rep's REAL screen. The
 * WatchBar in the root layout does the rest.
 */
export default function WatchEntry() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { enterSavedSession, setLiveAuto } = useDesignSession();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        const r = await watchSession(id);
        if (!r.row) throw new Error("Could not load the session.");
        enterSavedSession(r.row);
        // The rep's live row reads as "unsaved" to its owner; on the
        // manager's device that flag would make leaving offer to DELETE it.
        setLiveAuto(false);
        startWatch(id, r.row);
        router.replace(watchTarget(r.row) as any);
      } catch (e: any) {
        setError(e?.message ?? "Could not reach the session.");
      }
    })();
  }, [id]);

  return (
    <View style={styles.centered}>
      {error ? <Text style={styles.err}>{error}</Text> : <ActivityIndicator color={Colors.primary} />}
    </View>
  );
}

const styles = StyleSheet.create({
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: Space.lg },
  err: { color: Colors.text.secondary, fontSize: FontSize.small, textAlign: "center" },
});
