// Shared by EAS pre-install (before dependencies exist) and local OTA publishing.
// Read only the three literal exports, without executing a workstation config.
const keys = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "API_KEY"];

function validate(values) {
  const missing = keys.filter((key) => !values[key]?.trim());
  if (missing.length) throw new Error("Missing " + missing.join(", "));
  const url = values.SUPABASE_URL;
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) {
    throw new Error("SUPABASE_URL must be an HTTP or HTTPS URL");
  }
  if (/^(your-project-ref\.supabase\.co|ci\.invalid)$/i.test(new URL(url).hostname) ||
      ["your-anon-key-here", "ci-dummy-anon-key"].includes(values.SUPABASE_ANON_KEY.trim()) ||
      values.API_KEY.trim() === "your-api-key-here") {
    throw new Error("Replace example or CI credentials before release");
  }
}

function declaration(key) {
  return new RegExp(
    String.raw`^[ \t]*export\s+const\s+${key}\s*=\s*("(?:[^"\\\r\n]|\\.)*"|'[^'\\\r\n]*')[ \t]*;?[ \t]*(?://.*)?$`,
    "gm",
  );
}

function validateSource(source) {
  const values = {};
  for (const key of keys) {
    const re = declaration(key);
    const matches = [...source.matchAll(re)];
    if (matches.length !== 1) throw new Error("Expected one string export for " + key);
    const literal = matches[0][1];
    try {
      values[key] = literal.startsWith("'") ? literal.slice(1, -1) : JSON.parse(literal);
    } catch {
      throw new Error("Invalid string export for " + key);
    }
  }
  validate(values);
}

module.exports = { keys, declaration, validate, validateSource };
