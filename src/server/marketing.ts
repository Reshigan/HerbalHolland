// Owned-channel marketing with compliance built in: POPIA s69 consent per channel,
// do-not-contact suppression (NCC opt-out registry), CPA Regulation 4 send windows,
// copy screening and a full sender footer on every message.
import { db } from "./db";
import { contactEmailOf, legalNameOf } from "@/lib/contact";
import { sendBulk } from "./messaging";
import { audit, type Actor } from "./audit";
import { reportFailure } from "./alerts";
import { marketingWindow, nextMarketingSlot } from "@/lib/sa";
import { addDays } from "@/lib/format";
import { INTERESTS, SEGMENTS, type InterestKey, type SegmentKey } from "@/lib/rfm";
import { screenCopy } from "@/lib/compliance";
import { fmtPoints } from "@/lib/loyalty-rules";
import type { MsgChannel, Prisma, Tier } from "@/generated/prisma/client";
import { inBatches } from "@/lib/json-list";

export const CONSENT_FIELD = { WHATSAPP: "consentWhatsapp", SMS: "consentSms", EMAIL: "consentEmail", PUSH: "consentPush" } as const;

export class CampaignError extends Error {}

/** SQL twin of lib/rfm segmentOf, kept in the same precedence order. */
export function segmentWhere(segment: string, now = new Date()): Prisma.CustomerWhereInput {
  const d = (n: number) => addDays(now, -n);
  const champion: Prisma.CustomerWhereInput = { lastPurchaseAt: { gte: d(30) }, visits: { gte: 10 } };
  const isNew: Prisma.CustomerWhereInput = { firstPurchaseAt: { gte: d(30) }, visits: { gte: 1, lte: 2 } };
  switch (segment) {
    case "ALL":
      return {};
    case "PROSPECT":
      return { visits: 0 };
    case "CHAMPION":
      return champion;
    case "NEW":
      return { AND: [isNew, { NOT: champion }] };
    case "LOYAL":
      return { AND: [{ lastPurchaseAt: { gte: d(60) }, visits: { gte: 5 } }, { NOT: champion }, { NOT: isNew }] };
    case "PROMISING":
      return {
        AND: [
          { visits: { gte: 1 } },
          { NOT: isNew },
          { OR: [{ lastPurchaseAt: { gte: d(60) }, visits: { lt: 5 } }, { lastPurchaseAt: { gte: d(120), lt: d(60) }, visits: { lt: 3 } }] },
        ],
      };
    case "AT_RISK":
      return { lastPurchaseAt: { gte: d(120), lt: d(60) }, visits: { gte: 3 } };
    case "LAPSED":
      return { lastPurchaseAt: { lt: d(120) } };
    default:
      if (segment.startsWith("tier:")) return { tier: segment.slice(5) as Tier };
      if (segment.startsWith("interest:")) {
        // interests is a JSON list of distinct INTERESTS keys, so it holds the key at one of the first few positions.
        const key = segment.slice(9);
        return { OR: Object.keys(INTERESTS).map((_, i) => ({ interests: { path: `$[${i}]`, equals: key } })) };
      }
      return { id: "__none__" };
  }
}

export function segmentLabel(segment: string) {
  if (segment === "ALL") return "All members";
  if (segment.startsWith("tier:")) return `Tier: ${segment.slice(5).toLowerCase()}`;
  if (segment.startsWith("interest:")) return `Into ${INTERESTS[segment.slice(9) as InterestKey] ?? segment.slice(9)}`;
  return SEGMENTS[segment as SegmentKey]?.name ?? segment;
}

const audienceWhere = (segment: string, storeId?: string | null): Prisma.CustomerWhereInput => ({
  AND: [segmentWhere(segment), storeId ? { homeStoreId: storeId } : {}],
});

export async function audienceSize(segment: string, channel: MsgChannel, storeId?: string | null) {
  const where = audienceWhere(segment, storeId);
  const [total, reachable] = await Promise.all([
    db.customer.count({ where }),
    db.customer.count({ where: { AND: [where, { [CONSENT_FIELD[channel]]: true }] } }),
  ]);
  return { total, reachable };
}

/**
 * Sender identity on every marketing message; texts add "Reply STOP", emails carry an unsubscribe link instead.
 * Push comes from the Rewards app itself, so it only says where to turn it off (and stays short enough to show in full).
 */
export async function senderFooter(channel?: MsgChannel) {
  if (channel === "PUSH") return "\nTurn off in Rewards settings.";
  const hq = await db.company.findFirst({ where: { kind: "FRANCHISOR" } });
  const who = [legalNameOf(hq), hq?.address, hq?.phone, contactEmailOf(hq)].map((x) => x?.trim()).filter(Boolean).join(", ");
  return `\n${who}.${channel === "EMAIL" ? "" : " Reply STOP to opt out."}`;
}

function render(tpl: string, c: { firstName: string; points: number }, code?: string | null) {
  return tpl
    .replaceAll("{{firstName}}", c.firstName)
    .replaceAll("{{points}}", fmtPoints(c.points))
    .replaceAll("{{code}}", code ?? "");
}

const SEND_HOLD_MS = 15 * 60_000; // longer than one batch of 500 ever takes

export async function sendCampaign(id: string, actor: Actor, now = new Date()) {
  const c = await db.campaign.findUniqueOrThrow({ where: { id } });
  if (c.status === "SENT" || c.status === "CANCELLED") throw new CampaignError("This campaign has already been sent");
  const flags = screenCopy(c.message);
  if (flags.length) throw new CampaignError(`Copy needs changes: ${flags.map((f) => `"${f.term}": ${f.reason}`).join("; ")}`);

  const window = marketingWindow(now);
  if (!window.allowed) {
    const at = nextMarketingSlot(now);
    await db.campaign.update({ where: { id }, data: { status: "SCHEDULED", scheduledAt: at } });
    return { sent: 0, suppressed: 0, audience: 0, scheduledAt: at, reason: window.reason };
  }

  // Claim it before sending, so a double click or two scheduler runs send it once. While it sends it stays SCHEDULED
  // with `sentAt` set and `scheduledAt` a few minutes ahead, moved on after every batch: a send that is cut off is due
  // again when that time passes, and the scheduler (or "Send") carries on after the last member who got the message.
  const resumed = !!c.sentAt;
  if (resumed && c.status === "SCHEDULED" && c.scheduledAt && c.scheduledAt > now) throw new CampaignError("This campaign is being sent right now");
  const hold = () => new Date(Date.now() + SEND_HOLD_MS);
  const claimed = await db.campaign.updateMany({ where: { id, status: c.status, scheduledAt: c.scheduledAt }, data: { status: "SCHEDULED", scheduledAt: hold(), sentAt: c.sentAt ?? now } });
  if (!claimed.count) throw new CampaignError("This campaign has already been sent");
  const promo = c.promotionId ? await db.promotion.findUnique({ where: { id: c.promotionId } }) : null;
  const footer = await senderFooter(c.channel);
  const field = CONSENT_FIELD[c.channel];
  const where = audienceWhere(c.segment, c.storeId);
  // The message log is the record of how far it got: members are taken in id order, a batch is logged as it is sent.
  // ponytail: a stop between a batch's delivery and its log rows sends that batch (up to 500) again; log before sending if it ever matters
  let cursor = resumed ? (await db.messageLog.findFirst({ where: { campaignId: id, customerId: { not: null } }, orderBy: { customerId: "desc" }, select: { customerId: true } }))?.customerId ?? undefined : undefined;
  let sent = 0, suppressed = 0, audience = 0;
  try {
    for (;;) {
      const batch = await db.customer.findMany({
        where: cursor ? { AND: [where, { id: { gt: cursor } }] } : where,
        take: 500,
        orderBy: { id: "asc" },
        select: { id: true, firstName: true, phone: true, email: true, points: true, consentWhatsapp: true, consentSms: true, consentEmail: true, consentPush: true },
      });
      if (!batch.length) break;
      audience += batch.length;
      const contact = (b: (typeof batch)[number]) => (c.channel === "EMAIL" ? b.email : b.phone);
      const values = batch.map(contact).filter((v): v is string => !!v);
      const blocked = new Set(
        (await inBatches(values, (part) => db.suppression.findMany({ where: { value: { in: part }, OR: [{ channel: null }, { channel: c.channel }] }, select: { value: true } }))).map((s) => s.value),
      );
      const rows = batch.flatMap((b) => {
        const to = contact(b);
        if (!b[field] || !to || blocked.has(to)) {
          suppressed++;
          return [];
        }
        return [{ campaignId: c.id, customerId: b.id, to, channel: c.channel, subject: c.name, body: render(c.message, b, promo?.code) + footer }];
      });
      sent += await sendBulk(rows);
      cursor = batch[batch.length - 1].id;
      // Still ours, and for a while longer. Cancelled or edited meanwhile: stop here.
      if (!(await db.campaign.updateMany({ where: { id, status: "SCHEDULED", sentAt: { not: null } }, data: { scheduledAt: hold() } })).count) throw new CampaignError("This campaign was changed while it was being sent");
    }
  } catch (e) {
    // One that fails before reaching anyone (a segment that no longer exists) is closed, so the scheduler does not try
    // it for ever; one that got part of the way stays due and carries on.
    if (!audience && !(e instanceof CampaignError)) await db.campaign.updateMany({ where: { id, status: "SCHEDULED" }, data: { status: "SENT" } });
    throw e;
  }
  if (resumed) {
    // Counted from the record, since the run before did not get to save its numbers.
    const [all, logged, ok] = await Promise.all([db.customer.count({ where }), db.messageLog.count({ where: { campaignId: id } }), db.messageLog.count({ where: { campaignId: id, status: "SENT" } })]);
    [audience, sent, suppressed] = [all, ok, Math.max(0, all - logged)];
  }
  const closed = await db.campaign.updateMany({ where: { id, status: "SCHEDULED" }, data: { status: "SENT", audienceCount: audience, sentCount: sent, suppressedCount: suppressed } });
  if (!closed.count) throw new CampaignError("This campaign was changed while it was being sent");
  await audit(db, actor, "campaign.send", { storeId: c.storeId, entity: "Campaign", entityId: c.id, data: { sent, suppressed } });
  return { sent, suppressed, audience };
}

/** Called by the scheduler (cron/worker) to release campaigns held for a legal send window. One that fails is reported and the rest still go. */
export async function runDueCampaigns(now = new Date()) {
  const due = await db.campaign.findMany({ where: { status: "SCHEDULED", scheduledAt: { lte: now } }, select: { id: true } });
  const results = [];
  for (const c of due) {
    try {
      results.push(await sendCampaign(c.id, { type: "SYSTEM", name: "Scheduler" }, now));
    } catch (e) {
      // A CampaignError is expected: sent by someone else meanwhile, or its copy needs changes.
      if (!(e instanceof CampaignError)) await reportFailure(e, "cron runDueCampaigns");
    }
  }
  return results;
}

/** Last-touch attribution: sales stamped with the campaign (via its promo code or tracked link). */
export async function campaignResults(ids: string[]) {
  const rows = await db.sale.groupBy({ by: ["campaignId"], where: { campaignId: { in: ids } }, _sum: { totalCents: true }, _count: true });
  return new Map(rows.map((r) => [r.campaignId!, { revenueCents: r._sum.totalCents ?? 0, orders: r._count }]));
}
