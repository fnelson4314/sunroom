// Metro resolver config.
//
// Exists for ONE reason: @supabase/supabase-js ships its entry points only
// through a package.json `exports` map, whose conditions are "react-native",
// "import" and "require". Expo's default has package exports enabled but
// `unstable_conditionNames` EMPTY, so on web none of those branches match,
// resolution falls through to the `module` field, and the bundler dies with
// "specifies a main module field that could not be resolved (dist/index.mjs)".
//
// `require` — and ONLY `require` — is what belongs here:
//
//   - The platform conditions are already handled. Expo sets
//     `unstable_conditionsByPlatform` to {ios/android: ["react-native"],
//     web: ["browser"]}, so adding those to this static list does not help and
//     actively hurts: it would switch on "react-native" while bundling for web.
//
//   - Do NOT add "import". This list is a SET, not a priority order — the
//     PACKAGE's map order decides which condition wins. @babel/runtime lists
//     its helpers as {node, import, default} with "import" ahead of "default",
//     so switching "import" on hands a CJS `require()` the ESM build's module
//     namespace instead of the function it expects. The app then dies at
//     runtime, not at build time, with "_objectWithoutPropertiesLoose is not a
//     function" out of ExpoRoot. Metro is a CJS bundler; let it ask for CJS.
//
// The workaround doing the rounds for this error —
// `unstable_enablePackageExports = false` — also makes it go away, by making
// Metro ignore EVERY package's exports map project-wide. That quietly breaks
// any dependency whose entry points exist only in `exports` (increasingly the
// norm), and it breaks later, somewhere unrelated, long after anyone would
// connect it to this file.
const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

config.resolver.unstable_conditionNames = ["require"];

module.exports = config;
