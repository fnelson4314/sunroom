import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius } from "@/constants/Theme";
import { type Baseline, useDesignSession } from "@/contexts/DesignSession";
import { activateCheckpoint, deleteSession, updateDraft, updateSession } from "@/services/api";
import { dropParkedDraft } from "@/services/offlineQueue";
import { pingLive } from "@/services/livePing";
import { markDiscarded } from "@/services/livePresence";
import { confirmLeave, notice } from "@/utils/confirm";
import { goHome } from "@/utils/goHome";
import { finishOverride, getWatch, stopWatch } from "@/services/watchMode";
import {
  type DesignNow,
  designNow,
  holdAutoSave,
  openSaveDraft,
  saveBeforeLeaving,
} from "@/utils/leaveSaver";
import { Pressable, StyleSheet } from "react-native";

// "Leave this design" escape hatch, in the header of EVERY flow screen.
//
// A red-outlined HOME icon (user request 2026-08-27, replacing the labelled
// "✕ Exit" they had asked for on 2026-08-23 and then lived with). The colour is
// the part that matters and does not change: FlowNav (the centre dropdown) is
// the blue "way forward" through the steps, and blue is the app's only
// interactive colour — so this, the way OUT, stays outlined in the danger
// colour rather than competing as a second blue control.
//
// The icon is `home`, not `x`: it names the destination. Note the house glyph
// also means "a session" in the home list, so the round red frame is doing real
// work here — it is what stops this reading as "the customer's house".
//
// `goHome()` — the same "go home" the New Design buttons in editor/quote and
// session detail use. It is NOT a bare `router.dismissAll()`: that dispatches
// POP_TO_TOP, which is dropped in silence when there is nothing to pop, and
// that is the stack you get after a reload. See utils/goHome.ts.

export type FlowScreen = "camera" | "configure" | "preview" | "generate" | "editor" | "quote";

/**
 * WHAT CHANGED since the saved design was opened (user, 2026-10-11: Home on a
 * design that already had a row should offer Stay / Discard changes / Save
 * changes). `null` = nothing to compare against: a design created in this
 * visit, or one whose configurator was never opened (and nothing else on the
 * flow edits the design).
 *
 *   now      the configuration as it is now: the configurator's own state on
 *            that screen, otherwise the copy it published on its way out
 *   renders  the render urls on screen now, or null when there is none
 *
 * A NEW RENDER shares no url with the opened design: a generation, or a saved
 * version switched to. A touch-up appends to the list and a picked variation
 * only moves which one is live, so both overlap and neither counts.
 *
 * Discard can only undo a new render by switching back to the version that was
 * showing. With no version to switch back to, discarding the configuration
 * alone would leave a picture of a design the row no longer describes, so it
 * is not offered (`discardable: false`).
 */
export function designChanges(
  baseline: Baseline | null,
  draftId: string | null,
  now: DesignNow | null,
  renders: string[] | null,
): { changed: boolean; newRender: boolean; discardable: boolean } | null {
  if (!baseline || baseline.id !== draftId) return null;
  const configChanged =
    !!now && (now.stateJson !== baseline.stateJson || now.corners !== baseline.corners);
  const newRender =
    !!renders && renders.length > 0 && !renders.some((u) => baseline.renders.includes(u));
  const changed = configChanged || newRender;
  return {
    changed,
    newRender,
    discardable: changed && (!newRender || !!baseline.activeCheckpoint),
  };
}

/** The configuration the configurator last published, minus its _meta, in the
 *  same key order its own serialization uses (autoSaveDraft spreads it first). */
export function nowFromDraftState(ds: Record<string, unknown> | null): DesignNow | null {
  if (!ds) return null;
  const { _meta, ...state } = ds;
  return {
    stateJson: JSON.stringify(state),
    corners: ((_meta ?? {}) as Record<string, string>).wall_corners ?? "",
  };
}

/**
 * Put the row back the way it was opened. ORDER MATTERS: switching versions
 * copies that version's own config onto the row, so it goes FIRST and the
 * opened config is written over it, because the rep may have edited after
 * that version was rendered in an earlier visit. The total goes last, so it
 * lands on the version that is live by then (updateSession reprices the row
 * AND the active version).
 */
export async function discardToBaseline(b: Baseline, newRender: boolean): Promise<void> {
  if (newRender && b.activeCheckpoint) await activateCheckpoint(b.id, b.activeCheckpoint);
  await updateDraft(b.id, {
    draft_state: b.draftState,
    ...(b.sessionName ? { session_name: b.sessionName } : {}),
    ...(b.housePhotoUrl ? { house_photo_url: b.housePhotoUrl } : {}),
  });
  if (typeof b.totalPrice === "number") await updateSession(b.id, { total_price: b.totalPrice });
  // "" when the design had none: Print all then draws the points itself.
  if (b.captureImageUrl !== undefined)
    await updateSession(b.id, { capture_image_url: b.captureImageUrl ?? "" });
}

/**
 * WHAT LEAVING COSTS, by screen and by whether the design has a row, said
 * exactly (user, 2026-10-08: the old "anything you've changed since your last
 * render will be lost" was false -- edits ARE saved -- and scared reps). A
 * warning people learn is false is one they stop reading, so every line here
 * is a fact about the code:
 *
 *   no row      Nothing is in the sessions list. Leaving really does discard
 *               the photo, the points and the configuration. Red, as before.
 *               On the configurator it also OFFERS the save (saveText): the
 *               dialog's main button is "Save & exit", the same save box as
 *               the footer button of that name (user, 2026-10-08).
 *   changed     A saved design changed since it was opened (designChanges).
 *               Save changes & go home / Discard changes & go home / Stay on
 *               this page (user, 2026-10-11). Discard puts back only what
 *               changed in this visit, never the session.
 *   configure   Home SAVES FIRST (leaveSaver) and then leaves, so "saved" is
 *               true including the edit made a second ago. The render is not
 *               redrawn, and it says so when there is one.
 *   camera      Points re-plotted here reach the row only when the rep
 *               continues to the design; the saved design itself is safe.
 *   generate    The row exists (the screen creates it first) and the render
 *               runs on the server whether or not anyone is watching. Never
 *               offers Discard: the render landing later would undo it.
 *   the rest    Nothing on them is unsaved: the configurator saved on the way
 *               out, versions and renders are rows, quote inputs save as typed.
 *
 * Exported pure so the test can sweep every case.
 */
export function leaveCopy(
  screen: FlowScreen,
  saved: boolean,
  hasRender: boolean,
  changes: ReturnType<typeof designChanges> = null,
): {
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  destructive: boolean;
  /** The main button, when there is a save to offer. */
  saveText: string | null;
  /** The confirm button writes the opened design back (discardToBaseline). */
  discardsChanges: boolean;
} {
  const plain = { cancelText: "Stay", saveText: null, discardsChanges: false };
  if (!saved && screen !== "generate")
    return {
      title: "Leave without saving?",
      message:
        "This design hasn't been saved yet. Leaving without saving discards " +
        "the photo, the plotted points and everything you've configured.",
      confirmText: "Discard & leave",
      destructive: true,
      ...plain,
      saveText: screen === "configure" ? "Save & exit" : null,
    };
  if (screen !== "generate" && changes?.discardable)
    return {
      title: "Save your changes?",
      message:
        "You've changed this design since you opened it. Save the changes, or " +
        "discard them to put the design back the way it was when you opened " +
        "it. Either way you'll go to the home screen." +
        (changes.newRender
          ? " The render you made stays in the design's saved versions."
          : "") +
        (screen === "camera"
          ? " Points moved on this screen are only kept once you continue to the design."
          : ""),
      confirmText: "Discard changes & go home",
      cancelText: "Stay on this page",
      destructive: true,
      saveText: "Save changes & go home",
      discardsChanges: true,
    };
  if (screen === "configure")
    return {
      title: "Go to home?",
      message:
        (changes && !changes.changed
          ? "Nothing has changed since you opened this design. It's saved in your sessions."
          : "Your design will be saved to your sessions, including the changes " +
            "you just made.") +
        (hasRender && changes?.changed !== false
          ? " The render stays as it is until you generate again."
          : ""),
      confirmText: changes && !changes.changed ? "Go home" : "Save & go home",
      destructive: false,
      ...plain,
    };
  if (screen === "camera")
    return {
      title: "Go to home?",
      message:
        "Your saved design stays in your sessions. Points you've moved on " +
        "this screen are only kept once you continue to the design.",
      confirmText: "Go home",
      destructive: false,
      ...plain,
    };
  if (screen === "generate")
    return {
      title: "Go to home?",
      message:
        "The render keeps going and will show up in your sessions when it's done.",
      confirmText: "Go home",
      destructive: false,
      ...plain,
    };
  return {
    title: "Go to home?",
    message: "Everything is saved in your sessions. You can pick up where you left off.",
    confirmText: "Go home",
    destructive: false,
    ...plain,
  };
}

/** The way home from a flow screen, with the leave warning. ONE copy: the Home
 *  button and the logo (BrandMark) both call it, so they cannot disagree about
 *  what leaving costs. */
export function useLeaveHome(screen: FlowScreen) {
  const { draftId, lastRender, resetSession, baseline, draftState, localId, liveAuto } =
    useDesignSession();
  // A live row the camera made on its own (liveAuto) is NOT a save the rep
  // asked for: leaving still says "Leave without saving?", and Discard
  // deletes the row (user, 2026-10-15).
  const saved = (!!draftId && !liveAuto) || !!lastRender;

  const leave = async () => {
    // A WATCHING manager is on the rep's row: nothing is theirs to save or
    // discard (and its live flag would offer to DELETE the rep's design).
    // Home ends the watch; an edit still on its way under Override lands first.
    if (getWatch()) {
      await finishOverride();
      stopWatch();
      goHome();
      return;
    }
    const now = screen === "configure" ? designNow() : nowFromDraftState(draftState);
    const changes = designChanges(baseline, draftId, now, lastRender?.renderUrls ?? null);
    const copy = leaveCopy(screen, saved, !!lastRender, changes);

    // Only the configurator has edits that are not on the row yet, and only it
    // may write: see utils/leaveSaver.ts for why.
    const saveAndGo = async () => {
      if (screen === "configure") await saveBeforeLeaving();
      goHome();
    };

    const discard = async (b: Baseline, newRender: boolean) => {
      // Hold the configurator's own 3s save while the copy goes back, or a save
      // landing after it would put the discarded changes straight back.
      holdAutoSave(true);
      try {
        await discardToBaseline(b, newRender);
      } catch (e) {
        holdAutoSave(false);
        notice(
          "Your changes couldn't be discarded, so they're still saved. Check " +
            "your connection and try again.",
          "Couldn't discard changes",
        );
        return;
      }
      // A save parked offline earlier would replay the changes once signal
      // returns. Never throws.
      await dropParkedDraft({ draftId: b.id, localId });
      goHome();
      // Re-opening seeds fresh from the restored row, not from this visit's
      // render and config. After navigating, so the screen never shows empty.
      resetSession(null);
    };

    confirmLeave(
      copy.message,
      async () => {
        if (copy.discardsChanges && baseline && changes) {
          await discard(baseline, changes.newRender);
          return;
        }
        if (screen === "configure") await saveBeforeLeaving();
        // Marked BEFORE navigating, so Home's first render already hides it.
        if (!saved && screen !== "generate" && draftId && liveAuto) markDiscarded(draftId);
        goHome();
        // DISCARD MEANS DISCARD: an unsaved design is also kept on the device
        // so a refresh cannot lose it (services/sessionRecovery), and leaving
        // through this button is the rep saying to throw it away. Reset AFTER
        // navigating, so the screen being left never re-renders empty.
        if (!saved && screen !== "generate") {
          if (draftId && liveAuto) {
            // Held so a configurator save in flight cannot write it back.
            holdAutoSave(true);
            void deleteSession(draftId)
              .then(() => pingLive(draftId, "design"))
              .catch((e) => console.warn("Could not delete the discarded live row:", e));
          }
          resetSession(null);
        }
      },
      {
        title: copy.title,
        confirmText: copy.confirmText,
        cancelText: copy.cancelText,
        destructive: copy.destructive,
        alt: copy.saveText
          ? { text: copy.saveText, onPress: saved ? saveAndGo : () => openSaveDraft() }
          : undefined,
      },
    );
  };

  return leave;
}

export default function ExitToHome({ screen }: { screen: FlowScreen }) {
  const leave = useLeaveHome(screen);
  return (
    <Pressable
      onPress={leave}
      hitSlop={10}
      accessibilityRole="button"
      // The only name this control has now that the label is gone. Not
      // optional: an icon alone is not a name.
      accessibilityLabel="Leave this design and go back to the home screen"
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Icon name="home" size="md" color={Colors.white} />
    </Pressable>
  );
}

// A plain icon button on the app bar. It used to be a red-ringed circle on a
// red wash: the loudest object on every flow screen, for the action a rep
// should take least often in the middle of an appointment.
const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: Radius.md,
    borderWidth: Hairline.base,
    borderColor: "rgba(255,255,255,0.22)",
  },
  pressed: { backgroundColor: "rgba(255,255,255,0.14)" },
});
