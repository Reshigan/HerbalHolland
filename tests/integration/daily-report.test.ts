// The one morning email, built from the database: yesterday's sales per shop with a till, and what they say.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { addDays, dateOnly, startOfDaySA } from "@/lib/format";
import { buildWorld, resetDb } from "./world";

const sent = vi.hoisted(() => [] as { to: string; subject: string; text: string; html: string }[]);
vi.mock("@/server/email", async (real) => ({ ...(await real<object>()), sendEmail: async (e: { to: string; subject: string; text: string; html: string }) => void sent.push(e) }));

import { sendMembershipDigest } from "@/server/membership-digest";

beforeAll(async () => {
  await resetDb();
  const w = await buildWorld();
  const at = addDays(startOfDaySA(new Date()), -0.5); // midday yesterday
  await db.device.update({ where: { id: w.device.id }, data: { lastSeenAt: at } });
  await db.shift.create({ data: { storeId: w.store.id, openedById: w.manager.id, openingFloatCents: 0, openedAt: addDays(at, -3) } });
  await db.sale.create({
    data: { id: "sale-t1", number: "T-1", storeId: w.store.id, customerId: w.patient.id, subtotalCents: 65_000, totalCents: 65_000, vatCents: 8_478, costCents: 16_000, createdAt: at, lines: { create: { variantId: w.flowerV.id, qty: 1, unitPriceCents: 65_000, totalCents: 65_000, vatCents: 8_478, costCents: 16_000, allocations: [] } } },
  });
  await db.dailyStoreStat.create({ data: { storeId: w.store.id, date: dateOnly(at), channel: "POS", sales: 1, units: 1, grossCents: 65_000, vatCents: 8_478, costCents: 16_000, members: 1, cardCents: 65_000 } });
  process.env.MEMBERSHIP_DIGEST_TO = "owner@example.test";
});
afterAll(() => db.$disconnect());

it("sends one report with sales, stock, members and insights, once a day", async () => {
  expect(await sendMembershipDigest()).toMatchObject({ sent: 1 });
  expect(await sendMembershipDigest()).toEqual({ sent: 0 });
  expect(sent).toHaveLength(1);
  // HQ → Bots → "Send it now" sends again to everyone, whatever already went today.
  expect(await sendMembershipDigest(new Date(), { again: true })).toMatchObject({ sent: 1, pdf: false });
  expect(sent).toHaveLength(2);
  expect(sent[0].subject).toMatch(/daily report, .*: R650\.00 in 1 sale/);
  expect(sent[0].text).toMatch(/R650\.00 in 1 sale, average R650\.00, 1 with a member's card/);
  expect(sent[0].text).toMatch(/was never cashed up/);
  expect(sent[0].text).toMatch(/Best seller: .*3\.5g, 1 sold for R650\.00/);
  expect(sent[0].text).toMatch(/of 3 items have no stock/);
  expect(sent[0].text).toContain("Members: ");
  expect(sent[0].text).not.toMatch(/New members:/); // counts only: no member's name leaves the company
  // The trends: the four periods for all stores and each store, each against the period before.
  expect(sent[0].text).toMatch(/Trends, all stores:\n.*: R650\.00\n {2}Last 7 days: R650\.00/);
  expect(sent[0].html).toMatch(/Last 7 days[\s\S]*R650[\s\S]*All stores/);
  expect(sent[0].html).toMatch(/Retail \(stores\)[\s\S]*Wholesale \(agents\)[\s\S]*Together/);
});
