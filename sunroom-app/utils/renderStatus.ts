export function renderStatus(savedKey: string, currentKey: string): string {
  if (!savedKey) return "A saved render is available. Its original inputs could not be verified against this configuration.";
  return savedKey === currentKey
    ? "The render inputs match your saved design. Pricing-only changes may still affect the quote."
    : "The configuration has changed since this render. Regenerate to show these changes. Your saved render is still available in Design.";
}
