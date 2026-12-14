// EAS builds from a git archive, so the gitignored services/config.ts is not
// there. Runs as the `eas-build-pre-install` hook and writes it from the
// example plus three EAS environment variables (set them once on expo.dev:
// SUPABASE_URL, SUPABASE_ANON_KEY, API_KEY -- the same values as config.ts).
// Never overwrites a real config.ts on this workstation.
const fs = require("node:fs");
const out = "services/config.ts";
const { keys, declaration, validate, validateSource } = require("./release-config.cjs");
if (fs.existsSync(out)) {
  validateSource(fs.readFileSync(out, "utf8"));
  process.exit(0);
}
validate(process.env);
// Match the export name even when the template contains empty strings.
let source = fs.readFileSync("services/config.example.ts", "utf8");
for (const key of keys) {
  const pattern = declaration(key);
  if (source.match(pattern)?.length !== 1) {
    throw new Error(`eas-config: expected one string export for ${key} in config.example.ts`);
  }
  source = source.replace(pattern, () => `export const ${key} = ${JSON.stringify(process.env[key])};`);
}
validateSource(source);
fs.writeFileSync(out, source);
console.log("eas-config: wrote services/config.ts");
