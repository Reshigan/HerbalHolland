// Rewards inbox: what a member sees, unread counts, and the one push a launch or store event gets (members who allow
// push, haven't turned that kind off and weren't nudged in the last week; only in the CPA contact window).
import { db } from "./db";
import { sendBulk } from "./messaging";
import { APP_URL } from "./invoices";
import { asList } from "@/lib/json-list";
import { marketingWindow } from "@/lib/sa";
import { appearsAt, mayNudge, visibleTo, NUDGE_GAP_MS, type InboxMember } from "@/lib/inbox";

type Who = { id: string; createdAt: Date; homeStoreId: string | null; inboxMuted: unknown; inboxSeenAt: Date | null };

const member = (c: Who): InboxMember => ({ createdAt: c.createdAt, homeStoreId: c.homeStoreId, muted: asList(c.inboxMuted) });

/**
 * The member's messages, newest first, each with when it arrived and whether it is unread. `play`: the Play Store build
 * is Rewards only (Google allows no cannabis sales), so a message about specials doesn't show there at all.
 */
export async function memberInbox(c: Who, now = new Date(), play = false) {
  const all = await db.inboxMessage.findMany({ where: { active: true, OR: [{ publishAt: null }, { publishAt: { lte: now } }] }, orderBy: { createdAt: "desc" }, take: 200 });
  const who = member(c);
  return all
    .filter((m) => visibleTo(m, who, now) && !(play && m.url?.startsWith("/specials")))
    .map((m) => {
      const at = appearsAt(m, c.createdAt) ?? m.createdAt;
      return { ...m, at, unread: !c.inboxSeenAt || at > c.inboxSeenAt };
    })
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}

export async function unreadCount(c: Who, now = new Date(), play = false) {
  return (await memberInbox(c, now, play)).filter((m) => m.unread).length;
}

/** Launches and store events that are out and not yet pushed: one push each, to members who may be nudged. */
export async function inboxNudges(now = new Date()) {
  if (!marketingWindow(now).allowed) return { sent: 0 };
  const due = await db.inboxMessage.findMany({ where: { active: true, pushedAt: null, kind: { in: ["LAUNCH", "EVENT"] }, publishAt: { lte: now } } });
  let sent = 0;
  for (const m of due) {
    // Claim it first so two runs push it once.
    const claimed = await db.inboxMessage.updateMany({ where: { id: m.id, pushedAt: null }, data: { pushedAt: now } });
    if (!claimed.count) continue;
    const since = new Date(now.getTime() - NUDGE_GAP_MS);
    let cursor: string | undefined;
    for (;;) {
      const batch = await db.customer.findMany({
        where: {
          consentPush: true,
          pushSubs: { some: {} },
          OR: [{ lastNudgeAt: null }, { lastNudgeAt: { lt: since } }],
          ...(m.storeId && { homeStoreId: m.storeId }),
        },
        take: 500,
        ...(cursor && { skip: 1, cursor: { id: cursor } }),
        orderBy: { id: "asc" },
        select: { id: true, inboxMuted: true, lastNudgeAt: true },
      });
      if (!batch.length) break;
      cursor = batch[batch.length - 1].id;
      const to = batch.filter((c) => !asList(c.inboxMuted).includes(m.kind) && mayNudge(c.lastNudgeAt, now));
      if (!to.length) continue;
      sent += await sendBulk(to.map((c) => ({ customerId: c.id, to: c.id, channel: "PUSH" as const, subject: m.title, body: m.body.slice(0, 140), url: `${APP_URL()}/club/inbox` })));
      await db.customer.updateMany({ where: { id: { in: to.map((c) => c.id) } }, data: { lastNudgeAt: now } });
    }
  }
  return { sent };
}
