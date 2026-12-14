// PHONE LAYOUT (user, 2026-10-15): everything fits a phone, nothing changes on
// an iPad or a computer. Every phone rule keys off ONE width, PHONE_MAX.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const APP_ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, APP_ROOT), "utf8");

const hook = read("./hooks/useIsPhone.ts");
const max = +hook.match(/PHONE_MAX = (\d+)/)[1];
// An iPad in portrait is 744 at its narrowest: it must never get the phone layout.
assert.ok(max <= 744 && max >= 430, "PHONE_MAX sits between the biggest phone and the smallest iPad");
assert.ok(/const room = Math\.floor\(\(width - 62\) \/ ROOF_EAVE\);\s*if \(width < PHONE_MAX\) return \{ maxWidth: Math\.max\(200, room\), maxHeight: 360 \};\s*[\s\S]*?return room < 680 \? \{ maxWidth: room \} : \{\};/.test(hook), "wall drawing and its eave fit the card, phone and narrow tablet");

// The 2D wall drawing fits the card on a phone, in BOTH builders. It used to
// stay 680 wide and run off both edges.
for (const f of ["./components/configure/WallBuilder.tsx", "./components/configure/ScreenRoomBuilder.tsx"]) {
  const s = read(f);
  assert.ok(s.includes("const phoneCanvas = usePhoneCanvasBox();") && s.includes("{...phoneCanvas}"), `${f}: canvas sized for a phone`);
}

// The flow bar: on a phone Photos and Examples live in the step menu, because
// four controls on the right sat on top of each other.
const nav = read("./components/FlowNav.tsx");
assert.ok(nav.includes("const { tabs: inline, slimTabs } = useFlowBar();"), "tabs vs menu from the one rule");
{
  // Widths measured in a browser (2026-11-24) with a back arrow and a 4-digit
  // Examples count: the bar's parts never add up to more than the screen.
  const ts = (await import("typescript")).default;
  const src = read("./hooks/useIsPhone.ts").replace(/\r\n/g, "\n").match(/export function flowBar[\s\S]*?\n}/)[0];
  const flowBar = new Function(`${ts.transpile(src.replace("export ", ""))}; return flowBar;`)();
  for (let w = 640; w <= 1400; w += 1) {
    const b = flowBar(w);
    if (!b.tabs) continue;
    const need = 24 + 52 + (b.logo ? 128 : 0) + (b.slimTabs ? 277 : 309) + 8 + 8 + 162 + 8 +
      (b.definitionsWord ? 126 : 41) + 12 + (b.photosWord ? 93 : 41) + 96;
    assert.ok(need <= w, `flow bar needs ${need} at ${w}`);
  }
}
assert.ok(nav.includes("{inline && !IS_DEMO && <ExamplesButton />}"), "Examples pill only when the tabs are inline");
assert.ok(nav.includes('setSheet("photos")') && nav.includes('setSheet("examples")'), "menu opens Photos and Examples");
const layout = read("./app/_layout.tsx");
assert.ok(layout.includes('{!(phone && screen !== "preview") && <PhotosButton />}'), "Photos pill leaves the phone bar, except on Preview (no step menu there)");

// Home's account controls are one menu at EVERY width (2026-10-17), and the
// rep picker is the page title, not a header button.
const home = read("./app/(tabs)/index.tsx");
// Drawn with sign-in off too: the test link's bar used to be empty.
assert.ok(!/headerRight: authRequired/.test(home) && home.includes("signOut={authRequired ? signOut : undefined}"), "home bar always has its controls");
assert.ok(home.includes('accessibilityLabel="Menu"') && !home.includes("compact"), "home account menu at every width");
assert.ok(/disabled=\{!isAdmin\}\s*onPress=\{\(\) => setRepPickerOpen\(true\)\}/.test(home), "page title opens the rep picker for admins");

// The logo goes home; on a flow screen through the SAME leave warning as Home.
const header = read("./components/AppHeader.tsx");
assert.ok(header.includes("useLeaveHome(screen)") && header.includes("<FlowBrandMark screen={flowScreen}"), "flow logo warns before leaving");
// The AR measure screen is the photo step: the flow's logo width (not 760, or
// on an iPad in portrait the Photos pill ran over Definitions) and its warning.
assert.ok(/name === "ar-capture" \? "camera"/.test(header) && header.includes("flowScreen ? flow.logo"), "AR screen's bar is the photo step's");
assert.ok(read("./components/ExitToHome.tsx").includes("const leave = useLeaveHome(screen);"), "Home button and logo share one leave");

// Footers keep short labels on a phone instead of truncating.
assert.ok(read("./app/quote.tsx").includes('footerGroupPhone: { display: "contents" }'), "quote footer wraps as one row");
assert.ok(read("./app/preview.tsx").includes('phone ? "Generate" : "Looks right, generate"'), "preview footer label");
assert.ok(read("./app/session/[id].tsx").includes('phone ? "Edit design" : "Edit configuration"'), "session footer label");

// IPHONE EDGES AND SMALL PHONES (user, 2026-12-11).
// The 3D viewer: scene.html has no viewport tag, so a WKWebView laid it out
// 980 wide and the canvas (sized to the phone) drew in the top-left corner.
const frame = read("./components/SceneFrame.tsx");
assert.ok(/name="viewport" content="width=device-width, initial-scale=1/.test(frame) && frame.includes("html: withViewport(doc)"), "3D viewer page is laid out at the phone's width");
assert.ok(read("./components/SceneViewer.tsx").includes("paddingBottom: Space.md + insets.bottom"), "3D viewer buttons clear the home bar");
// The watch bar is the top of the screen while watching: it clears the status
// bar and the island, and the app bar under it does not pad a second time.
const watchBar = read("./components/WatchBar.tsx");
assert.ok(watchBar.includes("paddingTop: 6 + insets.top") && watchBar.includes("styles.barPhone"), "watch bar clears the status bar, two lines on a phone");
assert.ok(header.includes("const top = useWatch() ? 0 : insets.top;") && header.includes("{ paddingTop: top,"), "app bar under the watch bar does not pad again");
// Full-screen sheets sit over the app bar, so they clear the edges themselves.
for (const f of ["./components/DefinitionsSheet.tsx", "./components/ExamplesSheet.tsx", "./components/ContractReview.tsx", "./components/configure/SidingMatch.tsx"]) {
  const s = read(f);
  assert.ok(s.includes("const insets = useSafeAreaInsets();") && /insets\.top/.test(s) && /insets\.bottom/.test(s), `${f}: clears the status bar and home bar`);
}
// Home's filter switch runs the width of a phone, the sort beside the title;
// side by side they ran off a small phone or one with larger text.
assert.ok(home.includes("fill={!wideList}") && /\) : sessions\.length > 0 \? \(\s*sortButton/.test(home), "home filters fit a phone");
assert.ok(read("./components/ui/Segmented.tsx").includes("trackFill: { alignSelf: \"stretch\", flexGrow: 1"), "segmented fills its row");
// Configure's Next drops the step name beside Back on a small phone.
// Whether words fit side by side is asked in DEFAULT-SIZE text (useTextWidth:
// the width over the phone's text size), so larger text gets the small-phone
// layout too.
const cfg = read("./app/configure.tsx");
assert.ok(cfg.includes("const nextNamed = !!nextLabel && (isFirstStep || textW >= 400);") && cfg.includes("const tight = textW < 360;"), "Next fits a small phone or larger text");
assert.ok(/export function useTextWidth\(\) \{\s*const \{ fontScale \} = useWindowDimensions\(\);\s*return useUsableWidth\(\) \/ \(fakeFontScale\(\) \?\? fontScale \?\? 1\);/.test(read("./hooks/useIsPhone.ts")), "text width divides by the text size");
assert.ok(read("./app/session/[id].tsx").includes("textW < 384 && styles.actionsStack"), "session footer stacks when the words do not fit");

assert.ok(/export function useFlowBar\(\) \{[\s\S]*?return flowBar\(useTextWidth\(\)\);/.test(read("./hooks/useIsPhone.ts")), "flow bar's words chosen in default-size text");
// Larger text on the smallest phones.
assert.ok(read("./components/ui/OptionChip.tsx").includes('regular: { minWidth: "47%", maxWidth: "100%", flexGrow: 1 }'), "an option card is never wider than its row");
for (const [f, re] of [["./components/AppHeader.tsx", /markText\} allowFontScaling=\{false\}/], ["./app/login.tsx", /allowFontScaling=\{false\}/], ["./app/quote.tsx", /styles\.company\} allowFontScaling=\{false\}/]])
  assert.ok(re.test(read(f)), `${f}: the wordmark is a logo, not text`);
// The final pass: a phone on its side keeps the photo, the step title gives
// way before the bell, an archived card's buttons stay on the card.
const cam = read("./app/camera.tsx");
assert.ok(cam.includes("const short = useWindowDimensions().height < 500;") && cam.includes("short && styles.photoAreaShort") && cam.includes("compact={short}") && cam.includes("reviewFooterShort: { paddingTop: Space.sm, paddingBottom: Space.sm }"), "photo step on a phone on its side: slim card and bar, taller photo");
assert.ok(read("./components/camera/InstructionBanner.tsx").includes("if (compact) {"), "instruction card has a slim form");
const flowNav = read("./components/FlowNav.tsx");
assert.ok(flowNav.includes("const bareTrigger = textW < 300 || usableW < 340;") && /trigger: \{[\s\S]*?flexShrink: 1,\s*minWidth: 0,/.test(flowNav), "step menu title shrinks before the bell");
assert.ok(home.includes('cardActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 2, flexShrink: 1, maxWidth: "100%" }'), "card buttons wrap inside the card");
assert.ok(cfg.includes("gap: Space.sm, paddingLeft: Space.md }"), "wrapped total clears the screen edge");
assert.ok((read("./components/configure/WallBuilder.tsx").match(/unitsBtnText\} allowFontScaling=\{false\}/g) ?? []).length === 4, "units stepper glyphs keep their size");

console.log("phone layout: one breakpoint, drawing fits, menus carry what the bar cannot, iPhone edges clear");
