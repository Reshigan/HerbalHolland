// The one morning email, built from the database: yesterday's sales per shop with a till, and what they say.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { addDays, dateOnly, startOfDaySA } from "@/lib/format";
import { buildWorld, resetDb } from "./world";

const sent = vi.hoisted(() => [] as { to: string; subject: string; text: string; html: string }[]);
vi.mock("@/server/email", async (real) => ({ ...(await real<object>()), sendEmail: async (e: { to: string; subject: string; text: string; html: string }) => void sent.push(e) }));

import { buildDailyReport, sendMembershipDigest } from "@/server/membership-digest";

let w: Awaited<ReturnType<typeof buildWorld>>;

beforeAll(async () => {
  await resetDb();
  w = await buildWorld();
  const at = addDays(startOfDaySA(new Date()), -0.5); // midday yesterday
  await db.device.update({ where: { id: w.device.id }, data: { lastSeenAt: at } });
  await db.shift.create({ data: { storeId: w.store.id, openedById: w.manager.id, openingFloatCents: 0, openedAt: addDays(at, -3) } });
  await db.sale.create({
    data: { id: "sale-t1", number: "T-1", storeId: w.store.id, customerId: w.patient.id, subtotalCents: 65_000, totalCents: 65_000, vatCents: 8_478, costCents: 16_000, createdAt: at, lines: { create: { variantId: w.flowerV.id, qty: 1, unitPriceCents: 65_000, totalCents: 65_000, vatCents: 8_478, costCents: 16_000, allocations: [] } } },
  });
  await db.dailyStoreStat.create({ data: { storeId: w.store.id, date: dateOnly(at), channel: "POS", sales: 1, units: 1, grossCents: 65_000, vatCents: 8_478, costCents: 16_000, members: 1, cardCents: 65_000 } });
  await db.dailyVariantStat.create({ data: { storeId: w.store.id, date: dateOnly(at), variantId: w.flowerV.id, units: 1, netCents: 56_522, costCents: 16_000 } });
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
  expect(sent[0].subject).toMatch(/daily report, .*: retail R650 in 1 sale, /);
  // What changed and why leads, from the rollups: the day, the best seller with its margin, members and click and collect.
  expect(sent[0].text).toMatch(/What changed and why:\n {2}- R650 from 1 sale on \w{3} \d+ \w{3}\. Average basket R650\./);
  expect(sent[0].text).toMatch(/Best seller: .*3\.5g\. 1 unit for R565 ex VAT since \d+ \w{3}, 72% margin\./);
  expect(sent[0].text).toMatch(/Shifts never cashed up: Test Store/);
  expect(sent[0].text).toMatch(/R650\.00 in 1 sale, average R650\.00, 1 with a member's card/);
  expect(sent[0].text).toMatch(/of 3 items have no stock/);
  expect(sent[0].text).toContain("Members: ");
  expect(sent[0].text).not.toMatch(/New members:/); // counts only: no member's name leaves the company
  // The trends: the four periods for all stores, each against the period before.
  expect(sent[0].text).toMatch(/Trends, all stores:\n.*: R650\.00\n {2}Last 7 days: R650\.00/);
  expect(sent[0].html).toMatch(/What changed and why[\s\S]*Test Store[\s\S]*R650[\s\S]*All stores/);
  expect(sent[0].html).toContain("shareholders' daily report");
});

it("prints full pages: the day, the network, items, each store, stock, exceptions; never a member's name", async () => {
  const r = await buildDailyReport();
  const titles = [...r.reportHtml.matchAll(/<div class="ti">([^<]+)<\/div>/g)].map((m) => m[1]);
  // One day of trading: the store shares a page; no wholesale, so no wholesale page; little stock risk, so stock,
  // exceptions and members share a page.
  expect(titles).toEqual(["The day", "The network", "Items", "Stores", "Stock, exceptions and members"]);
  expect(r.reportHtml).toContain("Page 5 of 5");
  expect(r.doc.storeNotes[w.store.id][0].head).toMatch(/^R650 from 1 sale on /);
  const patient = await db.customer.findUniqueOrThrow({ where: { id: w.patient.id } });
  for (const out of [r.reportHtml, r.text, r.emailHtml(null)]) {
    expect(out).not.toMatch(new RegExp(`\\b${patient.firstName}\\b`));
    expect(out).not.toContain(patient.phone);
    expect(out).not.toContain(patient.memberNo);
  }
});
