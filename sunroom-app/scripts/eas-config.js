// EAS builds from a git archive, so the gitignored services/config.ts is not
// there. Runs as the `eas-build-pre-install` hook and writes it from the
// example plus three EAS environment variables (set them once on expo.dev:
// SUPABASE_URL, SUPABASE_ANON_KEY, API_KEY -- the same values as config.ts).
// Never overwrites a real config.ts on this workstation.
const fs = require("node:fs");
const out = "services/config.ts";
if (fs.existsSync(out)) process.exit(0);
const need = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "API_KEY"];
const missing = need.filter((k) => !process.env[k]?.trim());
if (missing.length) {
  console.error(`eas-config: set ${missing.join(", ")} as EAS environment variables`);
  process.exit(1);
}
if (!URL.canParse(process.env.SUPABASE_URL) || !/^https?:\/\//i.test(process.env.SUPABASE_URL)) {
  throw new Error("eas-config: SUPABASE_URL must be an HTTP or HTTPS URL");
}
// Match the export name even when the template contains empty strings.
let source = fs.readFileSync("services/config.example.ts", "utf8");
for (const key of need) {
  const declaration = new RegExp(`^export const ${key} *= *("[^"\\r\\n]*"|'[^'\\r\\n]*');`, "gm");
  if (source.match(declaration)?.length !== 1) {
    throw new Error(`eas-config: expected one string export for ${key} in config.example.ts`);
  }
  source = source.replace(declaration, () => `export const ${key} = ${JSON.stringify(process.env[key])};`);
}
fs.writeFileSync(out, source);
console.log("eas-config: wrote services/config.ts");
