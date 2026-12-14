import { DefinitionsButton, DefinitionsSheet } from "@/components/DefinitionsSheet";
import { ExamplesButton, ExamplesSheet, useExamples } from "@/components/ExamplesSheet";
import PhotosSheet from "@/components/PhotosSheet";
import { IS_DEMO } from "@/constants/Brand";
import Icon from "@/components/ui/Icon";
import { Colors } from "@/constants/Colors";
import { Radius, Shadow, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import { FLOW_STEPS, useDesignSession } from "@/contexts/DesignSession";
import { useFlowBar, useTextWidth, useUsableWidth } from "@/hooks/useIsPhone";
import { router } from "expo-router";
import { useState } from "react";
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { menuEdges } from "@/components/ScreenFrame";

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
  const { furthestStep, draftId, lastRender, quoteDraft, photoUri } =
    useDesignSession();
  const [open, setOpen] = useState(false);
  // The menu keeps clear of the island, an iPhone's notch side held sideways
  // and the home bar, and scrolls when it is taller than what is left: on its
  // side it ran under the notch and off the bottom (2026-12-11).
  const insets = useSafeAreaInsets();
  // Phone only: the menu also carries Photos and Examples, whose pills do not
  // fit a phone's bar beside the bell and home (they sat on top of each other).
  const [sheet, setSheet] = useState<"photos" | "examples" | "definitions" | null>(null);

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
          // No renderUrl: index 0 is the OLDEST render, not the pick. The
          // editor opens on the row's own render_url (QA 2026-10-29, finding 11).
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
              // No renderUrl: lastRender does not know which render is picked,
              // and its first one is the OLDEST. The quote shows the row's own
              // render_url, which is the pick (user, 2026-10-29).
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
  // INLINE TABS where they fit, the menu where they do not (2026-10 redesign).
  // The flow used to hide behind one blue "Configure v" pill on every width, so
  // a rep could not see where they were in the appointment, or that Quote was
  // one tap away, without opening a menu. Four short words fit a tablet bar; a
  // phone keeps the menu.
  const { tabs: inline, slimTabs } = useFlowBar();
  // A 320 phone at a larger text size: the ≡ goes (the ▾ already says menu)
  // so "Photo & Points" fits beside the bell instead of ending in "…". On any
  // 320-point screen too (an iPhone SE 1st gen, Display Zoom, an iPad's Slide
  // Over): beside Configure's back arrow it left "Configure" 79 of the 83 it
  // needs in Apple's font at the default text (sweep, 2026-12-14).
  const textW = useTextWidth();
  const usableW = useUsableWidth();
  const bareTrigger = textW < 300 || usableW < 340;

  const stateOf = (idx: number) => {
    const step = FLOW_STEPS[idx];
    const reached = idx <= furthestStep;
    const blocked =
      (step.route === "/editor" && !lastRender) ||
      (step.route === "/quote" && !lastRender && !quoteDraft);
    // The generate screen is between Configure and Design: it lights Design,
    // which is the thing it is making.
    const isCurrent = idx === current || (current === 2 && idx === 3);
    const disabled =
      isCurrent ||
      !reached ||
      blocked ||
      ("nonNavigable" in step && step.nonNavigable);
    return { isCurrent, disabled: !!disabled, reached };
  };

  return (
    <>
      <View style={styles.row}>
        {inline ? (
          <View style={styles.tabs} accessibilityRole="tablist">
            {FLOW_STEPS.map((step, idx) => {
              if ("nonNavigable" in step && step.nonNavigable) return null;
              const { isCurrent, disabled } = stateOf(idx);
              return (
                <Pressable
                  key={step.route}
                  onPress={() => go(idx)}
                  disabled={disabled}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isCurrent, disabled }}
                  style={({ hovered }: any) => [
                    styles.tab,
                    slimTabs && styles.tabSlim,
                    hovered && !disabled && styles.tabHover,
                  ]}
                >
                  <Text
                    style={[
                      styles.tabText,
                      isCurrent && styles.tabTextCurrent,
                      disabled && !isCurrent && styles.tabTextLocked,
                    ]}
                    numberOfLines={1}
                  >
                    {step.label === "Photo & Points" ? "Photo" : step.label}
                  </Text>
                  <View style={[styles.tabRule, slimTabs && styles.tabRuleSlim, isCurrent && styles.tabRuleOn]} />
                </Pressable>
              );
            })}
          </View>
        ) : (
          <Pressable
            style={({ pressed }) => [styles.trigger, bareTrigger && styles.triggerBare, pressed && styles.triggerPressed]}
            onPress={() => setOpen(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`${currentLabel}. Go to another step`}
          >
            {!bareTrigger && <Icon name="menu" size="md" color={Colors.white} />}
            <Text
              style={styles.triggerText}
              numberOfLines={1}
              // On a 320-point screen at its 1.3 cap "Configure" (108 pt in
              // Apple's font) had 109 beside the back arrow: 1.2 leaves ~9 spare.
              maxFontSizeMultiplier={usableW < 340 ? 1.2 : 1.3}
            >
              {currentLabel}
            </Text>
            <Icon name="chevron-down" size="sm" color={Colors.white} />
          </Pressable>
        )}
        <View style={styles.spacer} />
        {/* Not in demo mode: they are photos of real customers' finished jobs. */}
        {inline && !IS_DEMO && <ExamplesButton />}
        {/* Champion's own worksheet, so not in demo mode either. */}
        {inline && !IS_DEMO && <DefinitionsButton />}
      </View>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable style={[styles.backdrop, menuEdges(insets)]} onPress={() => setOpen(false)}>
          <View style={styles.menu}>
            <ScrollView bounces={false}>
            {FLOW_STEPS.map((step, idx) => {
              const { isCurrent, disabled, reached } = stateOf(idx);
              return (
                <Pressable
                  key={step.route}
                  style={[styles.item, isCurrent && styles.itemCurrent]}
                  disabled={disabled}
                  onPress={() => go(idx)}
                >
                  <Text
                    style={[
                      styles.itemText,
                      disabled && !isCurrent && styles.itemTextDisabled,
                      isCurrent && styles.itemTextCurrent,
                    ]}
                  >
                    {step.label}
                  </Text>
                  {isCurrent && <Icon name="check" size="sm" color={Colors.primary} />}
                  {!reached && <Icon name="lock" size="sm" color={Colors.text.tertiary} />}
                </Pressable>
              );
            })}
            <View style={styles.divider} />
            <Pressable
              style={styles.item}
              onPress={() => { setOpen(false); setSheet("photos"); }}
              accessibilityRole="button"
            >
              <Icon name="camera" size="sm" color={Colors.text.secondary} />
              <Text style={styles.itemText}>Photos</Text>
            </Pressable>
            {!IS_DEMO && <ExamplesRow onPress={() => { setOpen(false); setSheet("examples"); }} />}
            {!IS_DEMO && (
              <Pressable
                style={styles.item}
                onPress={() => { setOpen(false); setSheet("definitions"); }}
                accessibilityRole="button"
              >
                <Icon name="book-open" size="sm" color={Colors.text.secondary} />
                <Text style={styles.itemText}>Definitions</Text>
              </Pressable>
            )}
            </ScrollView>
          </View>
        </Pressable>
      </Modal>
      <PhotosSheet
        visible={sheet === "photos"}
        onClose={() => setSheet(null)}
        sessionId={draftId}
        mainPhoto={photoUri || null}
      />
      {sheet === "examples" && <ExamplesFromMenu onClose={() => setSheet(null)} />}
      {sheet === "definitions" && <DefinitionsSheet onClose={() => setSheet(null)} />}
    </>
  );
}

function ExamplesRow({ onPress }: { onPress: () => void }) {
  const { count } = useExamples();
  return (
    <Pressable style={styles.item} onPress={onPress} accessibilityRole="button">
      <Icon name="image" size="sm" color={Colors.text.secondary} />
      <Text style={styles.itemText}>Examples</Text>
      {count != null && count > 0 && <Text style={styles.itemCount}>{count}</Text>}
    </Pressable>
  );
}

function ExamplesFromMenu({ onClose }: { onClose: () => void }) {
  const { defaults } = useExamples();
  return <ExamplesSheet defaults={defaults} onClose={onClose} />;
}

const styles = StyleSheet.create({
  row: { flex: 1, flexDirection: "row", alignItems: "center", gap: Space.sm },
  spacer: { flex: 1 },
  tabs: { flexDirection: "row", alignItems: "stretch", alignSelf: "stretch" },
  tab: {
    justifyContent: "center",
    paddingHorizontal: Space.md,
    borderRadius: Radius.sm,
  },
  tabHover: { backgroundColor: "rgba(255,255,255,0.06)" },
  tabText: {
    fontSize: FontSize.callout,
    fontWeight: "500",
    color: Colors.chromeText,
  },
  tabTextCurrent: { color: Colors.white, fontWeight: "600" },
  tabTextLocked: { color: "rgba(255,255,255,0.42)" },
  // The one red thing in the bar: where you are.
  tabRule: {
    position: "absolute",
    left: Space.md,
    right: Space.md,
    bottom: 0,
    height: 3,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  tabSlim: { paddingHorizontal: Space.sm },
  tabRuleSlim: { left: Space.sm, right: Space.sm },
  tabRuleOn: { backgroundColor: Colors.accent },
  trigger: {
    flexDirection: "row",
    alignItems: "center",
    // Shrinks (the label ellipsizes) before it runs into the bell on a 320
    // phone at a larger text size.
    flexShrink: 1,
    minWidth: 0,
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm,
    borderRadius: Radius.sm,
    // "Photo & Points" at its 1.3 text cap is about 160 pt of the 163 that
    // 220 left it (sweep, 2026-12-14): room to spare where there is room.
    maxWidth: 240,
  },
  triggerPressed: { backgroundColor: "rgba(255,255,255,0.10)" },
  triggerBare: { paddingHorizontal: Space.xs },
  triggerText: {
    flexShrink: 1,
    fontSize: FontSize.label,
    fontWeight: "600",
    color: Colors.white,
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(11,26,48,0.45)",
    paddingTop: 64,
    paddingHorizontal: Space.md,
    alignItems: "flex-start",
  },
  menu: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    paddingVertical: Space.xs,
    flexShrink: 1,
    minWidth: 260,
    ...Shadow.lift,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Space.lg,
    paddingVertical: 14,
    gap: Space.md,
  },
  itemCurrent: {
    backgroundColor: Colors.surfaceAlt,
  },
  itemText: {
    flex: 1,
    fontSize: FontSize.callout,
    fontWeight: "500",
    color: Colors.text.primary,
  },
  itemTextCurrent: {
    fontWeight: "600",
  },
  itemCount: {
    fontSize: FontSize.small,
    fontWeight: "700",
    color: Colors.text.secondary,
  },
  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: Space.xs,
  },
  itemTextDisabled: {
    color: Colors.text.tertiary,
  },
});
