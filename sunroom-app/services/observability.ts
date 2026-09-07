/**
 * Error reporting — NATIVE build. Deliberately does nothing.
 *
 * The deployed target today is the web bundle, and `@sentry/browser` is a
 * browser SDK. A `Platform.OS === "web"` check would NOT keep it out of a
 * native bundle — Metro resolves `require()` statically, which is the same trap
 * that shipped expo-notifications into the web bundle and cost 430KB and half a
 * second of load time (see the platform-twin note in CLAUDE.md). Only a
 * platform FILE keeps a module out, so this is that file.
 *
 * If a native build ever ships, replace this with @sentry/react-native rather
 * than importing the browser SDK here.
 */

export function initObservability(): boolean {
  return false;
}

export function noteRep(_salespersonId: string | null | undefined): void {}

export function reportError(_e: unknown, _context?: string): void {}
