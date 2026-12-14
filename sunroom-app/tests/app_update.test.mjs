// OVER-THE-AIR UPDATES ARRIVE ON A PHONE THAT IS NEVER SWIPED AWAY
// (user, 2026-12-14: a 3D-view fix published days earlier was still missing
// on a phone in the field).   node tests/app_update.test.mjs
//
// app.json checks ON_LOAD only, and returning to a suspended app is not a
// load. hooks/useAppUpdate asks again on every return to the front and
// downloads in the background; the home screen offers the restart, and
// nothing reloads on its own.
import assert from "node:assert";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const hook = read("hooks/useAppUpdate.ts");
assert.match(hook, /AppState\.addEventListener\("change"[\s\S]*next === "active"[\s\S]*checkNow/, "asked on every return to the front");
assert.match(hook, /checkForUpdateAsync\(\)[\s\S]*fetchUpdateAsync\(\)/, "an update found is downloaded");
assert.match(hook, /Platform\.OS !== "web" && !__DEV__ && Updates\.isEnabled/, "never on the web or in development");
assert.ok(!/reloadAsync\(\)[\s\S]{0,40}\}\s*,\s*\[\s*\]/.test(hook) && (hook.match(/reloadAsync/g) || []).length === 1,
  "the only reload is the one the rep presses");
assert.match(read("app/_layout.tsx"), /function RootNavigator\(\) \{[\s\S]{0,400}useUpdateCheck\(\);/, "mounted once, at the root");
const home = read("app/(tabs)/index.tsx");
assert.match(home, /\{update\.ready \? \([\s\S]*label="Restart"[\s\S]*onPress=\{update\.restart\}/, "the home screen offers the restart");
const app = JSON.parse(read("app.json"));
assert.strictEqual(app.expo.updates.checkAutomatically, "ON_LOAD", "launch still checks too");
console.log("updates: asked on every return to the app, downloaded quietly, restart offered on the home screen");
