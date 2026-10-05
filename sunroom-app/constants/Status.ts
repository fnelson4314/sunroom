import { Colors } from "./Colors";

// One status vocabulary shared by every screen that shows a session's status
// (home list, session detail, ...). Previously two independently-maintained
// copies existed with different key sets — `saved_draft` was missing from one,
// so those sessions silently fell back to a raw status string with no color.
export const STATUS_COLORS: Record<string, string> = {
  complete: Colors.status.complete,
  failed: Colors.status.failed,
  // A stopped generation. Neutral, not red: the rep chose it.
  cancelled: Colors.text.tertiary,
  generating: Colors.status.generating,
  queued: Colors.status.generating,
  draft: Colors.status.draft,
  saved_draft: Colors.primary,
  // Deal statuses share this table so StatusBadge renders both kinds of pill.
  quoted: Colors.text.secondary,
  sent: Colors.status.generating,
  won: Colors.status.complete,
  lost: Colors.status.failed,
};

export const STATUS_LABELS: Record<string, string> = {
  complete: "Complete",
  failed: "Failed",
  cancelled: "Cancelled",
  generating: "Generating",
  queued: "Queued",
  draft: "Draft",
  saved_draft: "Saved Draft",
  quoted: "Quoted",
  sent: "Sent",
  won: "Won",
  lost: "Lost",
};

// ─── Sales pipeline ──────────────────────────────────────────────────────────
// Deliberately a SECOND vocabulary, on its own column. The statuses above are
// the generation state machine (draft → queued → generating → complete); "won"
// and "lost" are facts about the deal. A session can be both complete and lost,
// so one column cannot hold both.
export const DEAL_STATUSES = [
  { key: "quoted", label: "Quoted" },
  { key: "sent", label: "Sent" },
  { key: "won", label: "Won" },
  { key: "lost", label: "Lost" },
] as const;

export type DealStatus = (typeof DEAL_STATUSES)[number]["key"];

export function statusColor(status: string): string {
  return STATUS_COLORS[status] ?? Colors.text.tertiary;
}

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}
