import { ExamplesButton } from "@/components/ExamplesSheet";
import { IS_DEMO } from "@/constants/Brand";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Hairline, Radius, Shadow, Space } from "@/constants/Theme";
import { FontSize, Overline } from "@/constants/Typography";
import { FLOW_STEPS, useDesignSession } from "@/contexts/DesignSession";
import { router } from "expo-router";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";

// Header dropdown for jumping between the flow screens. Any step the user has
// already reached (index <= furthestStep) stays selectable in EITHER direction
// — once you've generated and seen Design/Quote, going back to Configure must
// not lock you out of them again, even with no changes made. Editor/Quote
// additionally require a render to exist. Every target hydrates from the
// draft row (draftId) so nothing is lost. `current` is this screen's index in
// FLOW_STEPS. Regeneration is a separate concern, handled by Configure's own
// Generate button (which reuses the existing render when nothing render-
// affecting changed, or asks to confirm when it did) — this menu never
// silently regenerates or discards a render just because the config moved on.
type Props = {
  current: number;
  // Called (and awaited) before actually navigating away, so in-progress edits
  // on the current screen aren't silently lost when jumping via this menu —
  // e.g. Configure passes its own draft-autosave here. Best-effort: a save
  // failure is not allowed to trap the user on the current screen.
  //
  // Its resolved value, when it is a row id, is the id used to navigate — see
  // the stale-closure note in `go` below.
  onBeforeNavigate?: () => Promise<string | null> | void;
};

export default function FlowNav({ current, onBeforeNavigate }: Props) {
  const { furthestStep, draftId, lastRender, quoteDraft } =
    useDesignSession();
  const [open, setOpen] = useState(false);

  const go = async (idx: number) => {
    setOpen(false);
    if (idx === current) return;
    // The auto-save RETURNS the row id, and on the first jump of a design it is
    // the id it just created. `draftId` from the context above cannot be: it was
    // captured before this await, so setDraftId's re-render never reaches it.
    // Navigating with the stale null sent `draftId: ""`, which the camera reads
    // as "brand new capture" and answers with resetSession — wiping the photo
    // and points the rep had just plotted. Same stale-closure family as the
    // autoSaveRef note in configure.tsx.
    let savedId: string | null = null;
    if (onBeforeNavigate) {
      try {
        savedId = (await onBeforeNavigate()) ?? null;
      } catch (e) {
        console.warn("FlowNav onBeforeNavigate failed:", e);
      }
    }
    const rowId = savedId || draftId || "";
    const step = FLOW_STEPS[idx];
    // The Editor needs a render - it IS the render. The Quote does not: with no
    // signal there is no render, and the price, the line items and the PDF are
    // exactly what the appointment cannot do without. A configured design
    // (quoteDraft) opens it on its own.
    if (step.route === "/editor" && !lastRender) return;
    if (step.route === "/quote" && !lastRender && !quoteDraft) return;
    if (step.route === "/editor") {
      router.replace({
        pathname: "/editor",
        params: {
          sessionId: lastRender!.sessionId,
          renderUrl: lastRender!.renderUrls[0] ?? "",
          renderUrls: JSON.stringify(lastRender!.renderUrls),
          draftId: rowId,
        },
      });
      return;
    }
    if (step.route === "/quote") {
      router.replace({
        pathname: "/quote",
        params: lastRender
          ? {
              sessionId: lastRender.sessionId,
              renderUrl: lastRender.renderUrls[0] ?? "",
              draftId: rowId,
            }
          : {
              // No render yet (offline, or the rep skipped it). The quote
              // prices itself from these and shows the customer's own photo.
              totalPrice: quoteDraft!.totalPrice,
              priceBreakdown: quoteDraft!.priceBreakdown,
              draftId: rowId,
            },
      });
      return;
    }
    // Camera / Configure hydrate the whole design from the draft row.
    router.replace({
      pathname: step.route,
      params: { draftId: rowId },
    });
  };

  const currentLabel = FLOW_STEPS[current]?.label ?? "";

  return (
    <>
      <View style={styles.row}>
      {/* Not in demo mode: they are photos of real customers' finished jobs. */}
      {!IS_DEMO && <ExamplesButton />}
      <Pressable
        style={({ pressed }) => [styles.trigger, pressed && styles.triggerPressed]}
        onPress={() => setOpen(true)}
        hitSlop={8}
      >
        <Icon name="menu" size="sm" color={Colors.white} />
        <Text style={styles.triggerText} numberOfLines={1}>
          {currentLabel}
        </Text>
        <Icon name="chevron-down" size="sm" color={Colors.white} />
      </Pressable>
      </View>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <View style={styles.menu}>
            <Text style={styles.menuHeader}>Go to</Text>
            {FLOW_STEPS.map((step, idx) => {
              // furthestStep only ever advances (see reachStep), so once a step
              // has been reached — including Design/Quote, which only mark
              // themselves reached after a real render exists — it stays
              // reachable in both directions for the rest of the session.
              const reached = idx <= furthestStep;
              // Must agree with go() above, which is the thing that actually
              // refuses: the Editor needs a render, the Quote needs either a
              // render or a priced configuration.
              const blocked =
                (step.route === "/editor" && !lastRender) ||
                (step.route === "/quote" && !lastRender && !quoteDraft);
              const isCurrent = idx === current;
              const disabled =
                isCurrent ||
                !reached ||
                blocked ||
                // Transient job screens (Generate) are never a jump target —
                // you can only ever be "here," not navigate here.
                ("nonNavigable" in step && step.nonNavigable);
              return (
                <Pressable
                  key={step.route}
                  style={[styles.item, isCurrent && styles.itemCurrent]}
                  disabled={disabled}
                  onPress={() => go(idx)}
                >
                  <View
                    style={[
                      styles.numBadge,
                      isCurrent && styles.numBadgeCurrent,
                      disabled && !isCurrent && styles.numBadgeDisabled,
                    ]}
                  >
                    <Text
                      style={[
                        styles.numText,
                        (isCurrent || !disabled) && styles.numTextActive,
                      ]}
                    >
                      {idx + 1}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.itemText,
                      disabled && !isCurrent && styles.itemTextDisabled,
                      isCurrent && styles.itemTextCurrent,
                    ]}
                  >
                    {step.label}
                  </Text>
                  {isCurrent && <Text style={styles.itemHere}>You're here</Text>}
                  {!reached && <Icon name="lock" size="sm" color={Colors.text.tertiary} />}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    gap: Space.sm,
    backgroundColor: Colors.primary,
    borderRadius: Radius.pill,
    paddingLeft: Space.md,
    paddingRight: Space.md,
    paddingVertical: Space.sm,
    maxWidth: 260,
    ...Shadow.ambient,
  },
  triggerPressed: {
    backgroundColor: Colors.primaryDark,
  },
  triggerText: {
    fontSize: FontSize.callout,
    fontWeight: "700",
    color: Colors.white,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(11,27,51,0.45)",
    paddingTop: 90,
    alignItems: "center",
  },
  menu: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    paddingVertical: Space.sm,
    minWidth: 300,
    borderWidth: Hairline.thin,
    borderColor: Colors.border,
    ...Shadow.lift,
  },
  menuHeader: {
    ...Overline,
    color: Colors.text.tertiary,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
    gap: Space.md,
  },
  itemCurrent: {
    backgroundColor: Colors.primaryTint,
  },
  itemText: {
    flex: 1,
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  itemTextCurrent: {
    color: Colors.primary,
  },
  itemTextDisabled: {
    color: Colors.text.tertiary,
  },
  numBadge: {
    width: 28,
    height: 28,
    borderRadius: Radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.primary,
  },
  numBadgeCurrent: {
    backgroundColor: Colors.primary,
  },
  numBadgeDisabled: {
    backgroundColor: Colors.border,
  },
  numText: {
    fontSize: FontSize.body,
    fontWeight: "800",
    color: Colors.text.tertiary,
  },
  numTextActive: {
    color: Colors.white,
  },
  itemHere: {
    fontSize: FontSize.small,
    fontWeight: "700",
    color: Colors.primary,
  },
});
