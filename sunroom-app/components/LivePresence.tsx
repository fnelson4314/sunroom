import { useDesignSession } from "@/contexts/DesignSession";
import { LEFT_SCREEN, onLiveChange, readLiveExtra, sendLive } from "@/services/livePresence";
import { flushCaptureShot } from "@/utils/captureShot";
import { usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";

const FLOW = new Set(["camera", "configure", "preview", "generate", "editor", "quote"]);

/**
 * Sends the rep's presence (which flow screen, which step) for the design they
 * are on, so a watching manager knows where to look. Mounted once in the root
 * layout. Renders nothing.
 *
 * On a change it sends within ~0.7s; otherwise a heartbeat every 15s keeps the
 * manager's "Live" badge lit. Off the flow screens (Home, session detail) it
 * says it LEFT, once, so the badge goes grey at once rather than after the
 * heartbeat goes stale (user, 2026-10-20).
 */
export default function LivePresence() {
  const path = usePathname();
  const screen = path.replace(/^\//, "").split("/")[0];
  const { draftId, furthestStep } = useDesignSession();
  const [tick, setTick] = useState(0);
  const last = useRef("");

  useEffect(() => onLiveChange(() => setTick((t) => t + 1)), []);

  // The design this device was LIVE on. Leaving the flow (or switching to a
  // different design) tells the server so at once. The server ignores anyone
  // but the owner, so a watching manager leaving changes nothing.
  const liveOn = useRef<string | null>(null);
  useEffect(() => {
    const here = draftId && FLOW.has(screen) ? draftId : null;
    const was = liveOn.current;
    if (was && was !== here) {
      void sendLive(was, { screen: LEFT_SCREEN });
      last.current = "";
    }
    liveOn.current = here;
  }, [draftId, screen]);

  // A camera screenshot taken before the row existed goes up once it does.
  useEffect(() => {
    void flushCaptureShot(draftId);
  }, [draftId]);

  useEffect(() => {
    if (!draftId || !FLOW.has(screen)) return;
    const live = { screen, furthest: furthestStep, ...readLiveExtra() };
    // The camera's points belong to the camera screen only.
    if (screen !== "camera") delete (live as { capture?: unknown }).capture;
    const key = JSON.stringify([draftId, live]);
    const t = setTimeout(() => {
      if (key === last.current) return;
      last.current = key;
      void sendLive(draftId, live);
    }, 700);
    return () => clearTimeout(t);
  }, [draftId, screen, furthestStep, tick]);

  useEffect(() => {
    if (!draftId || !FLOW.has(screen)) return;
    const beat = setInterval(() => {
      const live = { screen, furthest: furthestStep, ...readLiveExtra() };
      if (screen !== "camera") delete (live as { capture?: unknown }).capture;
      void sendLive(draftId, live);
    }, 15_000);
    return () => clearInterval(beat);
  }, [draftId, screen, furthestStep]);

  return null;
}
