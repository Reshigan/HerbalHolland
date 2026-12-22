// The Founding Members list. Until settings.launch.launchAt (when the list closes) members join the list while the
// shop trades as normal. The first `foundingCap` members to join are Founding Members: each gets the next number in join
// order as they join, keeps it for good, and holds at least `foundingTier` until `foundingMonths` after the list closes
// (Customer.tierFloor). Numbers are never moved, reused or taken back, so bringing friends earns the referral rewards
// (lib/referral-ladder) but not a different number. When the list closes, anyone on it without a number becomes a First
// Year Member, holding the same tier for `firstYearMonths`. A referral boost (Customer.boostTier) is held apart.
import { Prisma } from "@/generated/prisma/client";
import { db } from "./db";
import { getSettings } from "./settings";
import { cache } from "react";
import { TIERS } from "@/lib/loyalty-rules";

export async function launchState(now = new Date()) {
  const l = (await getSettings()).launch;
  const at = l.launchAt ? new Date(l.launchAt) : null;
  return { ...l, at, preLaunch: !!at && now < at };
}

// A tier's rank (SEED 0 … HARVEST 3), to compare tiers in SQL (they are text on SQLite).
const tierRank = (col: Prisma.Sql) => Prisma.sql`CASE ${col} ${Prisma.join(TIERS.map((t, i) => Prisma.sql`WHEN ${t.key} THEN ${i}`), " ")} ELSE 0 END`;
// The higher of a tier column and a tier.
const atLeast = (col: Prisma.Sql, tier: string) => Prisma.sql`CASE WHEN ${tierRank(col)} >= ${TIERS.findIndex((t) => t.key === tier)} THEN ${col} ELSE ${tier} END`;

const addMonths = (d: Date, n: number) => {
  const r = new Date(d);
  r.setMonth(r.getMonth() + n);
  return r;
};

/** The founder's card: always Founding Member #0001, whatever the list does. */
export const FOUNDER_MEMBER_NO = "HH0100001";

/** How many Founding places the list has used (members who joined before it closes), cached per request. */
export const foundingTaken = cache(async (now = new Date()) => {
  const s = await launchState(now);
  if (!s.at) return 0;
  return db.customer.count({ where: { createdAt: { lt: s.at } } });
});

/** A member's place on the list (1 = first to join): their founding number, or their join order if they have none. */
export async function waitlistPlace(customerId: string) {
  const s = await launchState();
  const c = s.at && (await db.customer.findUnique({ where: { id: customerId }, select: { foundingNo: true, createdAt: true } }));
  if (!s.at || !c || c.createdAt >= s.at) return null;
  return { place: c.foundingNo ?? (await db.customer.count({ where: { createdAt: { lte: c.createdAt } } })) };
}

/**
 * Numbers every member on the list who has no founding number yet, in join order (the founder first), while places
 * remain, and raises them to the founding tier. Runs at each join and every 15 minutes, so a join it missed is caught
 * up. One UPDATE statement: SQLite runs writes one at a time, so two joins can't take the same number, and a repeat
 * finds nobody left to number. Once the list has closed, the members left over become First Year Members.
 */
export async function assignFounding(now = new Date()) {
  const s = await launchState(now);
  if (!s.at) return { assigned: 0, firstYear: 0 };
  const tier = atLeast(Prisma.sql`c.tier`, s.foundingTier);
  const assigned = await db.$executeRaw`
    WITH next AS (
      SELECT id, (SELECT coalesce(max("foundingNo"), 0) FROM "Customer")
        + row_number() OVER (ORDER BY "memberNo" = ${FOUNDER_MEMBER_NO} DESC, "createdAt", id) AS no
      FROM "Customer" WHERE "foundingNo" IS NULL AND "createdAt" < ${s.at}
    )
    UPDATE "Customer" AS c SET "foundingNo" = next.no, "tierFloor" = ${s.foundingTier}, "tierFloorUntil" = ${addMonths(s.at, s.foundingMonths)}, tier = ${tier}
    FROM next WHERE c.id = next.id AND next.no <= ${s.foundingCap}`;
  const fyUntil = addMonths(s.at, s.firstYearMonths);
  // Only while their first year runs, so a floor that has lapsed is not given again.
  const firstYear = now < s.at || now >= fyUntil ? 0 : await db.$executeRaw`
    UPDATE "Customer" AS c SET "tierFloor" = ${s.foundingTier}, "tierFloorUntil" = ${fyUntil}, tier = ${tier}
    WHERE c."createdAt" < ${s.at} AND c."foundingNo" IS NULL AND c."tierFloor" IS NULL`;
  return { assigned, firstYear };
}

/**
 * When a tier floor or a referral boost lapses, it is cleared and the member holds the highest of what their 12-month
 * spend earns and whichever of the two is still running (lib/referral-ladder effectiveTier). Idempotent: a member is
 * only touched while something of theirs has lapsed and not yet been cleared.
 */
export async function expireTierFloors(now = new Date()) {
  const since = new Date(now.getTime() - 365 * 86_400_000);
  const spendRank = Prisma.sql`CASE ${Prisma.join(
    TIERS.map((t, i) => [t, i] as const).reverse().map(([t, i]) => Prisma.sql`WHEN coalesce(s.spend, 0) >= ${t.minCents} THEN ${i}`),
    " ",
  )} ELSE 0 END`;
  const floorRank = Prisma.sql`CASE WHEN c."tierFloorUntil" > ${now} THEN ${tierRank(Prisma.sql`c."tierFloor"`)} ELSE 0 END`;
  const boostRank = Prisma.sql`CASE WHEN c."boostUntil" > ${now} THEN ${tierRank(Prisma.sql`c."boostTier"`)} ELSE 0 END`;
  const tierOf = (rank: Prisma.Sql) => Prisma.sql`CASE ${rank} ${Prisma.join(TIERS.map((t, i) => Prisma.sql`WHEN ${i} THEN ${t.key}`), " ")} END`;
  const [{ floors, boosts }] = await db.$queryRaw<{ floors: number | bigint | null; boosts: number | bigint | null }[]>`
    SELECT sum(CASE WHEN "tierFloorUntil" <= ${now} THEN 1 ELSE 0 END) AS floors, sum(CASE WHEN "boostUntil" <= ${now} THEN 1 ELSE 0 END) AS boosts
    FROM "Customer" WHERE "tierFloorUntil" <= ${now} OR "boostUntil" <= ${now}`;
  if (!Number(floors ?? 0) && !Number(boosts ?? 0)) return { expired: 0, boostsExpired: 0 };
  await db.$executeRaw`
    UPDATE "Customer" AS c SET
      tier = ${tierOf(Prisma.sql`max(${spendRank}, ${floorRank}, ${boostRank})`)},
      "tierFloor" = CASE WHEN c."tierFloorUntil" <= ${now} THEN NULL ELSE c."tierFloor" END,
      "tierFloorUntil" = CASE WHEN c."tierFloorUntil" <= ${now} THEN NULL ELSE c."tierFloorUntil" END,
      "boostTier" = CASE WHEN c."boostUntil" <= ${now} THEN NULL ELSE c."boostTier" END,
      "boostUntil" = CASE WHEN c."boostUntil" <= ${now} THEN NULL ELSE c."boostUntil" END
    FROM (
      SELECT x.id, (SELECT sum(sa."totalCents") FROM "Sale" sa WHERE sa."customerId" = x.id AND sa."createdAt" > ${since}) AS spend
      FROM "Customer" x WHERE x."tierFloorUntil" <= ${now} OR x."boostUntil" <= ${now}
    ) s
    WHERE c.id = s.id`;
  return { expired: Number(floors ?? 0), boostsExpired: Number(boosts ?? 0) };
}
