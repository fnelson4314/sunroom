// Run the app on a real iPad through Expo Go, against the LIVE api.
// The iPad must be on the same Wi-Fi; scan the QR code with the Camera app.
// EXPO_PUBLIC_* are inlined at bundle time, and without the api url the
// bundle points at localhost:8000, which the iPad cannot reach.
// Same values as eas.json's "base" profile; change both together.
const { spawn } = require("node:child_process");

const child = spawn("npx", ["expo", "start", "--go", "--clear", ...process.argv.slice(2)], {
  stdio: "inherit",
  shell: true,
  env: {
    ...process.env,
    EXPO_PUBLIC_API_URL: "https://sunroom-backend-production.up.railway.app",
    EXPO_PUBLIC_SIDING_MATCH: "1",
  },
});

child.on("exit", (code) => process.exit(code ?? 0));
