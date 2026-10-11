import Icon from "@/components/ui/Icon";
import { Brand } from "@/constants/Brand";
import { goHome } from "@/utils/goHome";
import { Colors } from "@/constants/Colors";
import { Radius, Space } from "@/constants/Theme";
import { FontSize } from "@/constants/Typography";
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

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
export default function AppHeader({
  options,
  navigation,
  back,
}: {
  options: any;
  navigation: any;
  back?: { title?: string } | undefined;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // Home asks for the wordmark at every width (`headerBrand`): it is the one
  // screen with nothing else in the bar to say whose app this is.
  const showMark = width >= 760 || !!options.headerBrand;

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
    <View style={[styles.bar, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        {left ? <View style={styles.left}>{left}</View> : null}
        {showMark ? <BrandMark divider={!!title} /> : null}
        <View style={styles.title_}>{title}</View>
        {right ? <View style={styles.right}>{right}</View> : null}
      </View>
    </View>
  );
}

/** The company name, set as a wordmark. Static: Home is the house icon. */
export function BrandMark({
  onLongPress,
  divider = true,
}: {
  onLongPress?: () => void;
  /** The rule between the mark and the title. Off when there is no title. */
  divider?: boolean;
}) {
  return (
    <Pressable
      onLongPress={onLongPress}
      delayLongPress={1500}
      disabled={!onLongPress}
      style={[styles.mark, !divider && styles.markBare, { userSelect: "none" } as any]}
      accessibilityRole="header"
    >
      <Text style={styles.markText}>{Brand.company}</Text>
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
