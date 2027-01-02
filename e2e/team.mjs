// End-to-end test of the Team app, the store team's phone (Playwright + direct DB checks).
//   BASE_URL=http://localhost:3000 DATABASE_FILE=<the local D1 file> node e2e/team.mjs [outdir]   (seeded demo data, DEMO_MODE=true)
// A manager pairs a phone to PTA01 with their email and password (a PHONE device, not a till), signs in on it with the
// till PIN, and the phone is refused a shift. Lookup finds a product and shows its prices and stock; Orders starts
// packing an online order; Count saves a count into an open (blind) stock take; Me switches a notification category
// off and on; the lock button locks the phone; finally the manager unpairs it from Me.
// Re-runnable: the phone, its sessions and the stock take are deleted, and the order is put back as it was.
import { chromium } from "@playwright/test";
import { createDb } from "./_db.mjs";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const out = process.argv[2] ?? "test-results/e2e-team";
mkdirSync(out, { recursive: true });
const db = createDb();
await db.connect();
const q = async (sql, params = []) => (await db.query(sql, params)).rows;
const one = async (sql, params = []) => (await q(sql, params))[0];

const browser = await chromium.launch().catch(() => chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }));
const problems = [];
let current = "";
const ok = (msg) => console.log("  ✓", msg);
const fail = (msg) => { throw new Error(msg); };
const assert = (cond, msg) => (cond ? ok(msg) : fail(msg));
const step = (s) => ((current = s), console.log(`\n▸ ${s}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = (page, name) => page.screenshot({ path: `${out}/${String(++n).padStart(2, "0")}-${name}.png`, fullPage: true }).catch(() => undefined);
async function hydrated(locator) {
  const el = locator.first();
  await el.waitFor();
  for (let i = 0; i < 600; i++) {
    if (await el.evaluate((e) => Object.keys(e).some((k) => k.startsWith("__reactProps"))).catch(() => false)) return;
    await sleep(100);
  }
  throw new Error(`never hydrated: ${el}`);
}
async function until(fn, ms = 30_000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => null);
    if (v) return v;
    if (Date.now() > end) return null;
    await sleep(200);
  }
}

const run = Date.now().toString(36);
const PHONE_NAME = `E2E ${run}`;
const store = await one(`SELECT id, code FROM "Store" WHERE code = 'PTA01'`);
const manager = await one(`SELECT id, name FROM "User" WHERE "storeId" = $1 AND role = 'MANAGER' AND "pinHash" IS NOT NULL LIMIT 1`, [store.id]);
assert(manager, `PTA01's manager: ${manager?.name}`);
const order = await one(`SELECT id, code, status, events FROM "Order" WHERE "storeId" = $1 AND status = 'PLACED' AND fulfilment = 'COLLECT' ORDER BY "createdAt" LIMIT 1`, [store.id]);
const product = await one(
  `SELECT p.name AS name, v.id AS "variantId" FROM "StoreVariant" sv JOIN "Variant" v ON v.id = sv."variantId" JOIN "Product" p ON p.id = v."productId"
   WHERE sv."storeId" = $1 AND v.active AND p.status = 'ACTIVE' AND p."regClass" = 'CBD_FOOD' ORDER BY p.name LIMIT 1`,
  [store.id],
);
assert(product, `a ranged product to look up: ${product?.name}`);
// User.notify is a JSON list in a TEXT column: read either way.
const notifyOf = async (id) => {
  const v = (await one(`SELECT notify FROM "User" WHERE id = $1`, [id]))?.notify;
  return typeof v === "string" ? JSON.parse(v) : (v ?? []);
};
const deviceRow = () => one(`SELECT * FROM "Device" WHERE name = $1 ORDER BY "createdAt" DESC LIMIT 1`, [`Phone · ${PHONE_NAME}`]);
let takeId = null;

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctx.addCookies([{ name: "hh_age", value: "1", url: BASE }]);
ctx.on("page", (p) => p.on("pageerror", (e) => problems.push(`pageerror during “${current}”: ${e.message}`)));
const page = await ctx.newPage();
page.setDefaultTimeout(45_000);
page.setDefaultNavigationTimeout(120_000);

async function signIn() {
  await page.waitForURL(/\/team\/lock/);
  await hydrated(page.getByRole("button", { name: new RegExp(manager.name) }));
  await page.getByRole("button", { name: new RegExp(manager.name) }).click();
  for (const d of "1111") await page.getByRole("button", { name: d, exact: true }).click();
  await page.waitForURL(`${BASE}/team`);
}

try {
  step("A manager pairs the phone to PTA01 with their email and password");
  await page.goto(`${BASE}/team`);
  await page.waitForURL(/\/team\/pair/);
  await page.getByRole("heading", { name: "Pair this phone" }).waitFor();
  await hydrated(page.getByRole("button", { name: "Continue" }));
  await page.locator("#pair-email").fill("manager.pta01@herbalholland.com");
  await page.locator("#pair-password").fill("holland");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.locator("#till-name").fill(PHONE_NAME);
  await shot(page, "pair");
  await page.getByTestId("pair-submit").click();
  const device = await until(deviceRow);
  assert(device?.kind === "PHONE" && device.storeId === store.id && device.prefix.startsWith("PH"), `paired as a staff phone (${device?.name}, ${device?.prefix})`);

  step("A one-time code from the back office pairs another phone");
  {
    const office = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    await office.goto(`${BASE}/api/auth/demo?email=manager.pta01@herbalholland.com&next=/store/PTA01/settings`);
    await hydrated(office.locator("#phone-for"));
    await office.locator("#phone-for").fill("Code phone");
    await office.getByRole("button", { name: "Get phone code" }).click();
    const code = (await office.getByText(/Code for Code phone's phone/).textContent()).match(/[A-Z2-9]{4}-[A-Z2-9]{4}/)[0];
    await shot(office, "office-code");
    const other = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    await other.goto(`${BASE}/team`);
    await hydrated(other.locator("#pair-code"));
    await shot(other, "pair-code");
    await other.locator("#pair-code").fill(code);
    await other.getByRole("button", { name: "Pair this phone" }).click();
    await other.getByText("Who's signing in?").waitFor();
    assert(true, "the code pairs the phone, with no manager signed in on it");
  }

  step("Signs in with the till PIN on the lock screen");
  await page.getByText("Who's signing in?").waitFor();
  await shot(page, "lock");
  await signIn();
  // The first-run tour shows once.
  await page.getByRole("dialog").getByRole("button", { name: "Skip" }).click();
  await page.getByRole("heading", { name: /^Hi / }).waitFor();
  await page.getByRole("navigation", { name: "Team app" }).waitFor();
  await shot(page, "today");
  ok("Today shows, with the tab bar");

  step("The phone cannot open a shift (the till's routes refuse a PHONE)");
  const refused = await page.evaluate(() =>
    fetch("/api/pos/shift", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "open", floatCents: 10000 }) }).then(async (r) => ({ status: r.status, ...(await r.json()) })),
  );
  assert(refused.status === 401 && refused.code === "UNPAIRED", `shift refused: ${refused.status} ${refused.code}`);
  assert(!(await one(`SELECT id FROM "Shift" WHERE "deviceId" = $1`, [device.id])), "no shift was opened on the phone");

  step("Lookup finds a product and shows its prices and stock");
  await page.getByRole("navigation", { name: "Team app" }).getByRole("link", { name: "Lookup" }).click();
  await page.getByRole("heading", { name: "Lookup" }).waitFor();
  await page.getByRole("searchbox").or(page.locator("input[name=q]")).first().fill(product.name);
  await page.getByRole("button", { name: "Find" }).click();
  await page.getByRole("link", { name: new RegExp(product.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
  await page.getByText("Walk-in price").waitFor();
  await page.getByText("Member price").waitFor();
  await page.getByText("Available here").waitFor();
  await page.getByRole("heading", { name: "Product info" }).waitFor();
  await shot(page, "lookup-item");
  ok(`${product.name}: prices, stock and facts`);

  step("Orders: start packing an online order; handover stays on the till");
  await page.goto(`${BASE}/team/orders`);
  await page.getByText(/Hand orders over at the till/).waitFor();
  if (order) {
    const card = page.locator(`#o-${order.id}`);
    await hydrated(card.getByRole("button", { name: "Start packing" }));
    await card.getByRole("button", { name: "Start packing" }).click();
    const moved = await until(async () => (await one(`SELECT status FROM "Order" WHERE id = $1`, [order.id]))?.status === "PICKING");
    assert(moved, `${order.code} is being packed`);
    await page.locator(`#o-${order.id}`).getByRole("button", { name: "Ready for collection" }).waitFor();
  } else ok("no placed click & collect order at PTA01 in this data: skipped");
  await shot(page, "orders");

  step("Count: a blind stock take is counted on the phone");
  const levels = await q(`SELECT "variantId", "batchId", "onHand", "unitCostCents" FROM "StockLevel" WHERE "storeId" = $1 AND "onHand" > 0 ORDER BY "variantId" LIMIT 3`, [store.id]);
  takeId = `e2e-take-${run}`;
  await db.query(`INSERT INTO "StockTake" (id, number, "storeId", scope, blind, status, "createdById", "createdAt") VALUES ($1, $2, $3, 'FULL', true, 'COUNTING', $4, $5)`, [takeId, `ST-E2E-${run}`, store.id, manager.id, new Date()]);
  for (const [i, l] of levels.entries())
    await db.query(`INSERT INTO "StockTakeLine" (id, "stockTakeId", "variantId", "batchId", "expectedQty", "unitCostCents") VALUES ($1, $2, $3, $4, $5, $6)`, [`${takeId}-${i}`, takeId, l.variantId, l.batchId, l.onHand, l.unitCostCents]);
  // By id, as a notification opens it: the demo seed's own open take is dated 07:30 today, so it is the newest just after midnight.
  await page.goto(`${BASE}/team/count?take=${takeId}`);
  await page.getByRole("heading", { name: `ST-E2E-${run}` }).waitFor();
  await page.getByText(/Blind count/).waitFor();
  assert((await page.getByText(/· system \d/).count()) === 0, "the blind count shows no expected quantities");
  const input = page.locator(`#c-${takeId}-0`);
  await hydrated(input);
  await input.fill("5");
  await page.getByTestId("team-save-counts").click();
  await page.getByRole("status").filter({ hasText: "Saved 1 count" }).waitFor();
  const counted = await one(`SELECT "countedQty" FROM "StockTakeLine" WHERE id = $1`, [`${takeId}-0`]);
  assert(counted?.countedQty === 5, "the count is saved on the stock take");
  await shot(page, "count");

  step("Me: switch a notification category off and on");
  await page.goto(`${BASE}/team/me`);
  const prices = page.getByTestId("notify-prices");
  await hydrated(prices);
  await prices.click();
  const off = await until(async () => (await notifyOf(manager.id)).includes("prices"));
  assert(off && (await prices.getAttribute("aria-checked")) === "false", "price change notifications off");
  await prices.click();
  const on = await until(async () => !(await notifyOf(manager.id)).includes("prices"));
  assert(on, "and on again");
  await shot(page, "me");

  step("Lock the phone, sign in again, and the manager unpairs it");
  await page.getByTestId("team-lock").click();
  await signIn();
  await page.goto(`${BASE}/team/me`);
  await hydrated(page.getByRole("button", { name: "Unpair this phone" }));
  await page.getByRole("button", { name: "Unpair this phone" }).click();
  await page.getByTestId("team-unpair").click();
  await page.waitForURL(/\/team\/pair/);
  assert((await deviceRow())?.active === false, "the phone is unpaired");

  if (problems.length) fail(problems.join("\n"));
  console.log("\nTeam app journey passed.");
} catch (e) {
  console.error(`\n✗ ${current}: ${e.message}`);
  for (const c of browser.contexts()) for (const p of c.pages()) { console.error("  at", p.url()); await shot(p, "failed"); }
  process.exitCode = 1;
} finally {
  if (takeId) {
    await db.query(`DELETE FROM "StockTakeLine" WHERE "stockTakeId" = $1`, [takeId]);
    await db.query(`DELETE FROM "StockTake" WHERE id = $1`, [takeId]);
  }
  if (order) await db.query(`UPDATE "Order" SET status = $1, events = $2 WHERE id = $3`, [order.status, order.events, order.id]);
  const d = await deviceRow().catch(() => null);
  if (d) {
    await db.query(`DELETE FROM "Session" WHERE "deviceId" = $1`, [d.id]);
    await db.query(`DELETE FROM "Device" WHERE id = $1`, [d.id]);
  }
  await db.query(`UPDATE "User" SET notify = NULL WHERE id = $1`, [manager.id]);
  await browser.close();
  await db.end();
}
