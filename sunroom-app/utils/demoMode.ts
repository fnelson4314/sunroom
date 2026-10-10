import { CAN_TOGGLE_DEMO, IS_DEMO, setDemoMode } from "@/constants/Brand";
import { clearRecovery } from "@/services/sessionRecovery";
import { confirmLeave } from "@/utils/confirm";

/**
 * The hidden demo switch's one prompt, shared by its two triggers (the login
 * wordmark and the home account row). Wording never says "Champion": this
 * dialog is reachable FROM the demo, in front of whoever is watching.
 *
 * The in-progress design is dropped on the way across, so a real customer's
 * photo and config cannot restore into the demo after the reload (and a demo
 * design cannot restore into a real appointment).
 */
export function promptDemoToggle() {
  if (!CAN_TOGGLE_DEMO) return;
  confirmLeave(
    IS_DEMO
      ? "Switch back to the normal version? The app will reload."
      : "Switch to the generic demo version? The app will reload with a neutral brand and placeholder prices.",
    () => {
      clearRecovery()
        .catch(() => {})
        .finally(() => setDemoMode(!IS_DEMO));
    },
    {
      title: IS_DEMO ? "Leave demo mode?" : "Demo mode",
      confirmText: "Switch",
      cancelText: "Cancel",
      destructive: false,
    },
  );
}
