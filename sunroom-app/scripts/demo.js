// Start (or export) the app in DEMO brand: neutral name, generic programme
// wording, its own palette, placeholder prices. See constants/Brand.ts.
//
// This exists because `EXPO_PUBLIC_BRAND=demo expo start` is not portable:
// PowerShell rejects the inline-variable syntax, and cross-env is a dependency
// this repo does not need for five lines.
//
//   npm run demo              start the demo web server
//   npm run demo:export       build a static demo bundle
//   node scripts/demo.js start --android

const { spawn } = require("node:child_process");

const args = process.argv.slice(2);
const expoArgs = args.length ? args : ["start", "--web"];

const child = spawn("npx", ["expo", ...expoArgs], {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, EXPO_PUBLIC_BRAND: "demo" },
});

child.on("exit", (code) => process.exit(code ?? 0));
