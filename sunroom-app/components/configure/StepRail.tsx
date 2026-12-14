import Icon from "@/components/ui/Icon";
import Money from "@/components/ui/Money";
import { Colors } from "@/constants/Colors";
import { Hairline, Motion, Radius, Space } from "@/constants/Theme";
import { FontSize, Numeric } from "@/constants/Typography";
import { useEffect, useRef } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

export type RailStep = {
  /** The absolute step number (1-9); what onSelect hands back. */
  step: number;
  label: string;
  /** What is chosen on this step, in a few words. Sidebar only. */
  summary?: string | null;
  /** Dollars this step adds. Shown when above zero. */
  amount?: number;
  /** Something on this step is stopping Generate. */
  attention?: boolean;
};

/**
 * THE CONFIGURATOR'S STEP NAVIGATION (2026-10 redesign, replacing the 1-9
 * bubbles).
 *
 * The old indicator said where you were three times over: "STEP 1 OF 9", a
 * progress bar, and a row of nine numbered circles joined by a line, each
 * labelled underneath. Numbered circles are the stock wizard, and the numbers
 * carried nothing the labels did not.
 *
 * Two layouts, one list:
 *
 *   rail     a row of plain text tabs under the app bar, scrolled so the
 *            current one is in view. Phones and portrait tablets.
 *   sidebar  the same steps down the left, each with WHAT IS CHOSEN on it and
 *            what it adds to the price. Wide screens (landscape iPad, laptop).
 *            It is the quote building up as the rep works, and it is what a
 *            customer looking across the table actually wants to read.
 *
 * A step marked `attention` has something on it that is blocking Generate.
 * That is a real state, so it earns the one coloured mark on the list.
 */
export default function StepRail({
  steps,
  current,
  onSelect,
  variant,
  title,
}: {
  steps: RailStep[];
  current: number;
  onSelect: (step: number) => void;
  variant: "rail" | "sidebar";
  /** Whose design this is. Sidebar only. */
  title?: string;
}) {
  return variant === "sidebar" ? (
    <Sidebar steps={steps} current={current} onSelect={onSelect} title={title} />
  ) : (
    <Rail steps={steps} current={current} onSelect={onSelect} />
  );
}

function Rail({
  steps,
  current,
  onSelect,
}: {
  steps: RailStep[];
  current: number;
  onSelect: (step: number) => void;
}) {
  const scroll = useRef<ScrollView>(null);
  const xs = useRef<Record<number, number>>({});
  // The step last scrolled into view.
  const shown = useRef<number | null>(null);

  const reveal = (step: number, animated: boolean) => {
    const x = xs.current[step];
    if (x === undefined) return;
    scroll.current?.scrollTo({ x: Math.max(0, x - 48), animated });
    shown.current = step;
  };

  // Keep the current tab in view: on a phone only four or five fit, and a rep
  // pressing Next from Deck would otherwise lose sight of where they are.
  useEffect(() => reveal(current, true), [current]);

  // ...and when Configure OPENS on a later step (back from Photos, a refresh),
  // `current` is set before the tabs are measured, so the effect above finds
  // no position and the rail sat on Setup / Demo / Concrete with "7/9" beside
  // it (iPhone SE simulator, 2026-12-14). The tab's own layout finishes it.
  const measured = (step: number, x: number) => {
    xs.current[step] = x;
    if (step === current && shown.current !== current) reveal(current, false);
  };

  const index = steps.findIndex((s) => s.step === current);

  return (
    <View style={styles.railWrap} {...({ dataSet: { watchAllow: "1" } } as any)}>
      <ScrollView
        ref={scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.railRow}
        accessibilityRole="tablist"
      >
        {steps.map((s, i) => {
          const on = s.step === current;
          const passed = i < index;
          return (
            <Pressable
              key={s.step}
              onPress={() => onSelect(s.step)}
              onLayout={(e) => measured(s.step, e.nativeEvent.layout.x)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${s.label}${s.attention ? ", needs attention" : ""}`}
              style={({ hovered }: any) => [styles.tab, hovered && !on && styles.tabHover]}
            >
              <View style={styles.tabInner}>
                {s.attention ? (
                  <View style={styles.attnDot} />
                ) : passed ? (
                  <Icon name="check" size={13} color={Colors.text.tertiary} />
                ) : null}
                <Text style={[styles.tabText, on && styles.tabTextOn]} numberOfLines={1}>
                  {s.label}
                </Text>
              </View>
              <View style={[styles.tabRule, on && styles.tabRuleOn]} />
            </Pressable>
          );
        })}
      </ScrollView>
      <Text style={styles.railCount} accessibilityElementsHidden>
        <Text style={Numeric}>{index + 1}</Text>/<Text style={Numeric}>{steps.length}</Text>
      </Text>
    </View>
  );
}

function Sidebar({
  steps,
  current,
  onSelect,
  title,
}: {
  steps: RailStep[];
  current: number;
  onSelect: (step: number) => void;
  title?: string;
}) {
  return (
    <ScrollView
      style={styles.side}
      contentContainerStyle={styles.sideList}
      accessibilityRole="tablist"
      // A watching manager may step through the design without Override,
      // on the tablet sidebar as on the phone strip (user, 2026-10-20).
      {...({ dataSet: { watchAllow: "1" } } as any)}
    >
      <Text style={styles.sideTitle} numberOfLines={2}>
        {title || "New design"}
      </Text>
      {steps.map((s) => {
        const on = s.step === current;
        return (
          <Pressable
            key={s.step}
            onPress={() => onSelect(s.step)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={({ hovered, pressed }: any) => [
              styles.sideItem,
              (hovered || pressed) && !on && styles.sideItemHover,
              on && styles.sideItemOn,
            ]}
          >
            <View style={[styles.sideBar, on && styles.sideBarOn]} />
            <View style={styles.sideText}>
              <View style={styles.sideHead}>
                <Text style={[styles.sideLabel, on && styles.sideLabelOn]} numberOfLines={1}>
                  {s.label}
                </Text>
                {s.attention ? (
                  <Text style={styles.attnText}>Needs info</Text>
                ) : s.amount && s.amount > 0 ? (
                  <Money style={styles.sideAmount} text={`$${Math.round(s.amount).toLocaleString()}`} />
                ) : null}
              </View>
              {s.summary ? (
                <Text style={styles.sideSummary} numberOfLines={2}>
                  {s.summary}
                </Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const ease =
  Platform.OS === "web"
    ? ({ transitionDuration: `${Motion.fast}ms`, transitionProperty: "background-color" } as any)
    : null;

const styles = StyleSheet.create({
  // ── rail ──
  railWrap: {
    flexDirection: "row",
    alignItems: "stretch",
    backgroundColor: Colors.surface,
    borderBottomWidth: Hairline.base,
    borderBottomColor: Colors.border,
  },
  railRow: { paddingHorizontal: Space.sm, alignItems: "stretch" },
  tab: { paddingHorizontal: Space.md, justifyContent: "center", ...ease },
  tabHover: { backgroundColor: Colors.surfaceAlt },
  tabInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 15,
  },
  tabText: {
    fontSize: FontSize.body,
    fontWeight: "500",
    color: Colors.text.secondary,
  },
  tabTextOn: { color: Colors.primary, fontWeight: "600" },
  tabRule: {
    position: "absolute",
    left: Space.md,
    right: Space.md,
    bottom: 0,
    height: 3,
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
  },
  tabRuleOn: { backgroundColor: Colors.primary },
  attnDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.status.failed,
  },
  railCount: {
    alignSelf: "center",
    paddingHorizontal: Space.md,
    fontSize: FontSize.caption,
    color: Colors.text.tertiary,
    borderLeftWidth: Hairline.base,
    borderLeftColor: Colors.border,
  },

  // ── sidebar ──
  side: {
    width: 300,
    flexGrow: 0,
    backgroundColor: Colors.surface,
    borderRightWidth: Hairline.base,
    borderRightColor: Colors.border,
  },
  sideList: { paddingVertical: Space.lg, paddingHorizontal: Space.sm, gap: 2 },
  sideTitle: {
    fontSize: FontSize.subhead,
    fontWeight: "700",
    color: Colors.text.primary,
    paddingHorizontal: Space.md,
    paddingTop: Space.xs,
    paddingBottom: Space.md,
  },
  sideItem: {
    flexDirection: "row",
    gap: Space.md,
    paddingVertical: Space.md,
    paddingRight: Space.md,
    borderRadius: Radius.md,
    ...ease,
  },
  sideItemHover: { backgroundColor: Colors.surfaceAlt },
  sideItemOn: { backgroundColor: Colors.primaryTint },
  sideBar: { width: 3, borderRadius: 2, marginLeft: 4 },
  sideBarOn: { backgroundColor: Colors.primary },
  sideText: { flex: 1, gap: 3 },
  sideHead: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: Space.sm,
  },
  sideLabel: {
    flexShrink: 1,
    fontSize: FontSize.callout,
    fontWeight: "600",
    color: Colors.text.primary,
  },
  sideLabelOn: { color: Colors.primary },
  sideAmount: {
    ...Numeric,
    fontSize: FontSize.small,
    fontWeight: "600",
    color: Colors.text.secondary,
  },
  sideSummary: { fontSize: FontSize.small, color: Colors.text.tertiary },
  attnText: {
    fontSize: FontSize.caption,
    fontWeight: "600",
    color: Colors.status.failed,
  },
});
