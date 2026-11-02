// EAS builds from a git archive, so the gitignored services/config.ts is not
// there. Runs as the `eas-build-pre-install` hook and writes it from the
// example plus three EAS environment variables (set them once on expo.dev:
// SUPABASE_URL, SUPABASE_ANON_KEY, API_KEY -- the same values as config.ts).
// Never overwrites a real config.ts on this workstation.
const fs = require("node:fs");
const out = "services/config.ts";
if (fs.existsSync(out)) process.exit(0);
const need = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "API_KEY"];
const missing = need.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`eas-config: set ${missing.join(", ")} as EAS environment variables`);
  process.exit(1);
}
fs.writeFileSync(
  out,
  fs
    .readFileSync("services/config.example.ts", "utf8")
    .replace("https://your-project-ref.supabase.co", process.env.SUPABASE_URL)
    .replace("your-anon-key-here", process.env.SUPABASE_ANON_KEY)
    .replace("your-api-key-here", process.env.API_KEY),
);
console.log("eas-config: wrote services/config.ts");
