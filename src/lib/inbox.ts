// Rewards inbox rules (pure): who sees which message, and when a member may be nudged by push.
// The inbox is quiet by design: a welcome, the story a week at a time, launches, and events at the member's own store.

export const INBOX_KINDS = ["WELCOME", "STORY", "LAUNCH", "EVENT"] as const;
export type InboxKind = (typeof INBOX_KINDS)[number];
/** Kinds a member can turn off (the welcome is a one-off). */
export const MUTABLE_KINDS: InboxKind[] = ["STORY", "LAUNCH", "EVENT"];
export const KIND_LABEL: Record<InboxKind, string> = { WELCOME: "Welcome", STORY: "Our story", LAUNCH: "New in store", EVENT: "At your store" };
/** At most one inbox push per member per week. */
export const NUDGE_GAP_MS = 7 * 24 * 3_600_000;

const DAY = 24 * 3_600_000;

export type InboxMsg = { kind: string; storeId: string | null; dayOffset: number | null; publishAt: Date | null; active: boolean };
export type InboxMember = { createdAt: Date; homeStoreId: string | null; muted: string[] };

/** When the message reaches this member: joining + dayOffset for WELCOME/STORY, publishAt for LAUNCH/EVENT. */
export function appearsAt(m: InboxMsg, joinedAt: Date): Date | null {
  if (m.kind === "WELCOME" || m.kind === "STORY") return m.dayOffset == null ? null : new Date(joinedAt.getTime() + m.dayOffset * DAY);
  return m.publishAt;
}

export function visibleTo(m: InboxMsg, who: InboxMember, now: Date) {
  if (!m.active) return false;
  if (m.kind !== "WELCOME" && who.muted.includes(m.kind)) return false;
  if (m.storeId && m.storeId !== who.homeStoreId) return false;
  const at = appearsAt(m, who.createdAt);
  return !!at && at <= now;
}

export function mayNudge(lastNudgeAt: Date | null, now: Date) {
  return !lastNudgeAt || now.getTime() - lastNudgeAt.getTime() >= NUDGE_GAP_MS;
}
