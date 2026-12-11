import Icon from "@/components/ui/Icon";
import { useLeaveHome, type FlowScreen } from "@/components/ExitToHome";
import { Brand } from "@/constants/Brand";
import { useFlowBar } from "@/hooks/useIsPhone";
import { goHome } from "@/utils/goHome";
import { Colors } from "@/constants/Colors";
import { Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useUsableWidth } from "@/hooks/useIsPhone";
import { useWatch } from "@/services/watchMode";

/**
 * THE APP BAR, one for every screen (2026-10 redesign).
 *
 * It replaces the navigator's default header, which drew a title in the middle
 * of the grey canvas and left every screen to bolt pills onto it: a red
 * Examples pill, a blue dropdown pill and a red-ringed home circle, three
 * shapes in two brand colours fighting over the top of the page.
 *
 * Now the frame is one band in the brand's own blue (Colors.chrome), white type:
 * the same frame on every screen, so the work below it is what changes. It is a
 * RENDERER for the options screens already set, not a new API. `headerLeft`,
 * `headerTitle` and `headerRight` keep working exactly as before, because the
 * flow screens set them through `navigation.setOptions` and two of them depend
 * on the per-key merge (see the note above the Stack in app/_layout.tsx).
 */
// The screens that carry ExitToHome (app/_layout.tsx): their logo has to warn too.
const FLOW_SCREENS = new Set(["camera", "configure", "preview", "generate", "editor", "quote"]);
/**
 * The flow screen a route is, for the bar. The AR measure screen is the photo
 * step: it carries the step tabs and the photo step's tools (app/_layout.tsx
 * flowTools("camera")). Counted as anything else it showed the wordmark from
 * 760 wide as well as the tabs, and on an iPad in portrait (820) the Photos
 * pill ran over the Definitions button (2026-12-10).
 */
const flowScreenOf = (name?: string): FlowScreen | null =>
  name === "ar-capture" ? "camera" : name && FLOW_SCREENS.has(name) ? (name as FlowScreen) : null;

export default function AppHeader({
  options,
  navigation,
  route,
  back,
}: {
  options: any;
  navigation: any;
  route?: { name: string };
  back?: { title?: string } | undefined;
}) {
  const insets = useSafeAreaInsets();
  // A watching manager's WatchBar is above this bar and clears the status bar
  // itself (components/WatchBar.tsx); padding again left a gap the island's height.
  const top = useWatch() ? 0 : insets.top;
  const width = useUsableWidth();
  // Home asks for the wordmark at every width (`headerBrand`): it is the one
  // screen with nothing else in the bar to say whose app this is.
  const flow = useFlowBar();
  const flowScreen = flowScreenOf(route?.name);
  const showMark = !!options.headerBrand || (flowScreen ? flow.logo : width >= 760);

  // An explicit `headerLeft` wins, including one that returns null (configure
  // and editor hide back on purpose). Only an UNSET one gets the default back.
  // A screen opened straight from a link or a refresh has nothing behind it
  // to go back to; for those, back means home rather than no way out. Not on
  // the flow screens: they carry ExitToHome on the right, whose leave warning
  // is the only thing between an unsaved capture and the bin.
  const left =
    options.headerLeft !== undefined
      ? options.headerLeft({ tintColor: Colors.white, canGoBack: !!back })
      : back
        ? <HeaderBack onPress={() => navigation.goBack()} />
        : !options.headerBrand && !options.headerRight
          ? <HeaderBack onPress={goHome} label="Home" />
          : null;

  const title =
    typeof options.headerTitle === "function" ? (
      options.headerTitle({ children: options.title ?? "", tintColor: Colors.white })
    ) : (
      <Text style={styles.title} numberOfLines={1}>
        {options.headerTitle ?? options.title ?? ""}
      </Text>
    );

  const right = options.headerRight?.({ tintColor: Colors.white, canGoBack: !!back });

  return (
    <View style={[styles.bar, { paddingTop: top, paddingLeft: insets.left, paddingRight: insets.right }]}>
      <View style={styles.row}>
        {left ? <View style={styles.left}>{left}</View> : null}
        {showMark ? (
          flowScreen ? (
            <FlowBrandMark screen={flowScreen} divider={!!title} />
          ) : (
            // Home is already home; everywhere else the logo goes there, the
            // way it does on most sites (user, 2026-10-17).
            <BrandMark divider={!!title} onPress={options.headerBrand ? undefined : goHome} />
          )
        ) : null}
        <View style={styles.title_}>{title}</View>
        {right ? <View style={styles.right}>{right}</View> : null}
      </View>
    </View>
  );
}

/** A flow screen's logo: home, through the same leave warning as its Home button. */
function FlowBrandMark({ screen, divider }: { screen: FlowScreen; divider: boolean }) {
  const leave = useLeaveHome(screen);
  return <BrandMark divider={divider} onPress={leave} />;
}

/** The company name, set as a wordmark. Pressing it goes home where given onPress. */
export function BrandMark({
  onPress,
  onLongPress,
  divider = true,
}: {
  onPress?: () => void;
  onLongPress?: () => void;
  /** The rule between the mark and the title. Off when there is no title. */
  divider?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={1500}
      disabled={!onPress && !onLongPress}
      hitSlop={6}
      style={({ pressed }) => [styles.mark, !divider && styles.markBare, pressed && onPress && { opacity: 0.7 }, { userSelect: "none" } as any]}
      accessibilityRole={onPress ? "link" : "header"}
      accessibilityLabel={onPress ? `${Brand.company}, go to the home screen` : undefined}
    >
      {/* A logo, not text: it keeps its size at any text size. */}
      <Text style={styles.markText} allowFontScaling={false}>{Brand.company}</Text>
      <View style={styles.markRule} />
    </Pressable>
  );
}

/** Back, sized and toned for the bar. Exported for screens that set their own. */
export function HeaderBack({
  onPress,
  label = "Back",
}: {
  onPress: () => void;
  label?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed, hovered }: any) => [
        styles.iconBtn,
        (pressed || hovered) && styles.iconBtnActive,
      ]}
    >
      <Icon name="chevron-left" size="lg" color={Colors.white} />
    </Pressable>
  );
}

export const HEADER_HEIGHT = 60;

const styles = StyleSheet.create({
  bar: {
    backgroundColor: Colors.chrome,
  },
  row: {
    height: HEADER_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: Space.md,
    gap: Space.md,
  },
  left: { flexDirection: "row", alignItems: "center" },
  title_: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center" },
  right: { flexDirection: "row", alignItems: "center", gap: Space.sm },
  title: {
    color: Colors.white,
    fontSize: FontSize.label,
    fontWeight: "600",
  },
  mark: {
    paddingRight: Space.md,
    marginRight: Space.xs,
    borderRightWidth: 1,
    borderRightColor: Colors.chromeLine,
    alignSelf: "stretch",
    justifyContent: "center",
  },
  markBare: { borderRightWidth: 0 },
  markText: {
    color: Colors.white,
    fontSize: FontSize.callout,
    fontWeight: "800",
    letterSpacing: 2.2,
    fontStyle: "italic",
  },
  markRule: {
    height: 3,
    width: 22,
    marginTop: 3,
    backgroundColor: Colors.accent,
    transform: [{ skewX: "-20deg" }],
  },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBtnActive: { backgroundColor: "rgba(255,255,255,0.10)" },
});
