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
assert.ok(/width < PHONE_MAX \? \{ maxWidth: Math\.max\(200, width - 62\)/.test(hook), "phone canvas fits the card");

// The 2D wall drawing fits the card on a phone, in BOTH builders. It used to
// stay 680 wide and run off both edges.
for (const f of ["./components/configure/WallBuilder.tsx", "./components/configure/ScreenRoomBuilder.tsx"]) {
  const s = read(f);
  assert.ok(s.includes("const phoneCanvas = usePhoneCanvasBox();") && s.includes("{...phoneCanvas}"), `${f}: canvas sized for a phone`);
}

// The flow bar: on a phone Photos and Examples live in the step menu, because
// four controls on the right sat on top of each other.
const nav = read("./components/FlowNav.tsx");
assert.ok(nav.includes("const inline = width >= PHONE_MAX;"), "tabs vs menu at PHONE_MAX");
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
assert.ok(header.includes("useLeaveHome(screen)") && header.includes("FLOW_SCREENS.has(route.name)"), "flow logo warns before leaving");
assert.ok(read("./components/ExitToHome.tsx").includes("const leave = useLeaveHome(screen);"), "Home button and logo share one leave");

// Footers keep short labels on a phone instead of truncating.
assert.ok(read("./app/quote.tsx").includes('footerGroupPhone: { display: "contents" }'), "quote footer wraps as one row");
assert.ok(read("./app/preview.tsx").includes('phone ? "Generate" : "Looks right, generate"'), "preview footer label");
assert.ok(read("./app/session/[id].tsx").includes('phone ? "Edit design" : "Edit configuration"'), "session footer label");

console.log("phone layout: one breakpoint, drawing fits, menus carry what the bar cannot");
