import { useAuth } from "@/contexts/Auth";
import { onMessageTap } from "@/services/notify";
import { registerDevice } from "@/services/pushRegistration";
import { router, useRootNavigationState } from "expo-router";
import { useEffect, useState } from "react";

/**
 * Registers this device for message notifications (services/pushRegistration)
 * and opens the conversation when one is tapped, including the tap that
 * launched the app: held until the navigator is ready to take it.
 */
export default function MessagePush() {
  const { isAdmin, userId } = useAuth();
  const ready = !!useRootNavigationState()?.key;
  const [rep, setRep] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    registerDevice(isAdmin).catch((e) => console.warn("Could not register for notifications:", e));
  }, [userId, isAdmin]);

  useEffect(() => onMessageTap(setRep), []);

  useEffect(() => {
    if (!ready || !rep) return;
    router.navigate({ pathname: "/messages", params: { rep } });
    setRep(null);
  }, [ready, rep]);

  return null;
}
