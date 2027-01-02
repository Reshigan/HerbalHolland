// End-to-end test of the rep app (Playwright + direct DB checks).
//   BASE_URL=http://localhost:3000 DATABASE_FILE=<the local D1 file> node e2e/rep.mjs [outdir]   (seeded demo data, DEMO_MODE=true)
// HQ adds a sales rep, sets their pay and targets and gives them a trade account. The rep signs in on a phone with
// the temporary password, chooses their own, plans a visit, checks in (the phone's position is saved), records the
// interest and need, adds quantities at trade prices, places the order (it is theirs, and counts in their sales) and
// checks out. A shop without an account is visited with the location refused ("no location"). The rep cannot open
// HQ, a store manager cannot open the rep app, and HQ's visit log shows where the rep was.
// HQ also sets the month's wholesale target and the account's, and the rep sees the account's.
// Re-runnable: the rep, their plan, visits, order and the targets are put back at the end.
import { chromium } from "@playwright/test";
import { createDb } from "./_db.mjs";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const out = process.argv[2] ?? "test-results/e2e-rep";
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
const NAME = `E2E Rep ${run}`;
// The rep signs in with a mobile number and a 6-digit PIN.
const MOBILE = `07${String(Date.now()).slice(-8)}`;
const PHONE = `+27${MOBILE.slice(1)}`;
const OWN = "482915";
const PROSPECT = `E2E Corner Shop ${run}`;
const HERE = { latitude: -29.7784, longitude: 30.8369, accuracy: 9 };
const MONTH = new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 7); // South African time
const account = await one(`SELECT id, name, number FROM "TradeAccount" WHERE status = 'APPROVED' AND terms = 'PREPAID' ORDER BY number LIMIT 1`);
assert(account, `seeded approved prepaid trade account: ${account?.name}`);
const repRow = () => one(`SELECT * FROM "User" WHERE phone = $1`, [PHONE]);

async function context(opts = {}) {
  const ctx = await browser.newContext(opts);
  await ctx.addCookies([{ name: "hh_age", value: "1", url: BASE }]);
  ctx.on("page", (p) => p.on("pageerror", (e) => problems.push(`pageerror during “${current}”: ${e.message}`)));
  const page = await ctx.newPage();
  page.setDefaultTimeout(45_000);
  page.setDefaultNavigationTimeout(120_000);
  return { ctx, page };
}
const demo = (page, email, next) => page.goto(`${BASE}/api/auth/demo?email=${encodeURIComponent(email)}&next=${next}`);
const targetIds = [`${MONTH}:all`, `${MONTH}:${account.id}`];
const targetsBefore = await q(`SELECT * FROM "TradeTarget" WHERE id IN ($1, $2)`, targetIds);

try {
  step("HQ adds a rep, sets pay and targets, and gives them an account");
  const { page: hq } = await context({ viewport: { width: 1440, height: 1000 } });
  await demo(hq, "hq@herbalholland.com", "/hq/trade/reps");
  await hydrated(hq.getByRole("button", { name: "Add rep" }));
  await hq.getByLabel("Full name").fill(NAME);
  await hq.getByLabel("Mobile number").fill(MOBILE);
  await hq.getByRole("button", { name: "Add rep" }).click();
  const told = await hq.getByText(/and the temporary PIN/).textContent();
  const TEMP = told.match(/temporary PIN\s+(\d{6})\s+\(/)?.[1];
  assert(TEMP, "the temporary PIN is shown once");
  const rep = await until(repRow);
  assert(rep?.role === "TRADE_REP" && rep.mustChangePassword, "the rep exists and must choose a password");
  await hq.reload();
  const card = hq.locator("div", { has: hq.getByRole("heading", { name: NAME, exact: true }) }).filter({ has: hq.getByRole("button", { name: "Save" }) }).last();
  await hydrated(card.getByRole("button", { name: "Save" }));
  await card.getByLabel("Paid by").selectOption("SALARY_COMMISSION");
  await card.getByLabel("Commission (% of sales)").fill("5");
  await card.getByLabel("Monthly target (R)", { exact: true }).fill("1000");
  await card.getByLabel("Bonus at the monthly target (R)").fill("500");
  await card.getByLabel("Bonus at the monthly target (R)").press("Enter");
  await card.getByText(`Saved for ${NAME}.`).waitFor();
  const plan = await one(`SELECT * FROM "TradeRepPlan" WHERE "repId" = $1`, [rep.id]);
  assert(plan.pay === "SALARY_COMMISSION" && plan.commissionBps === 500 && plan.monthTargetCents === 100_000 && plan.bonusCents === 50_000, "pay, commission, target and bonus are saved");
  await hq.goto(`${BASE}/hq/trade/accounts/${account.id}`);
  await hydrated(hq.getByLabel("Looked after by"));
  await hq.getByLabel("Looked after by").selectOption(rep.id);
  await hq.locator("form", { has: hq.getByLabel("Looked after by") }).getByRole("button", { name: "Save" }).click();
  await hq.getByText(`${NAME} now looks after this account.`).waitFor();
  assert((await one(`SELECT "repId" FROM "TradeAccount" WHERE id = $1`, [account.id])).repId === rep.id, "the account is the rep's");
  await shot(hq, "hq-account-rep");

  step("HQ sets the month's wholesale target and the account's own");
  await hq.goto(`${BASE}/hq/trade/targets?q=${account.number}`);
  await hydrated(hq.getByRole("button", { name: "Save target" }));
  await hq.getByLabel("Sales, ex VAT (R)").fill("250 000");
  await hq.getByRole("button", { name: "Save target" }).click();
  await hq.getByRole("status").filter({ hasText: /^Saved from / }).first().waitFor();
  await hq.getByRole("button", { name: `monthly target for ${account.name}` }).click();
  await hq.getByRole("textbox", { name: `Monthly target for ${account.name}` }).fill("12000");
  await hq.getByRole("textbox", { name: `Monthly target for ${account.name}` }).press("Enter");
  await hq.getByRole("status").filter({ hasText: /R12,000 a month from / }).first().waitFor();
  const set = await q(`SELECT "tradeAccountId", "salesCents" FROM "TradeTarget" WHERE month = $1 AND ("tradeAccountId" IS NULL OR "tradeAccountId" = $2)`, [MONTH, account.id]);
  assert(set.find((t) => !t.tradeAccountId)?.salesCents === 25_000_000 && set.find((t) => t.tradeAccountId)?.salesCents === 1_200_000, "both targets are saved for this month");
  await shot(hq, "hq-targets");

  step("The rep signs in on a phone and chooses a password");
  const { ctx, page } = await context({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, geolocation: HERE, permissions: ["geolocation"] });
  await page.goto(`${BASE}/rep`);
  await page.waitForURL(/\/rep\/sign-in/);
  await page.getByLabel("Mobile number").waitFor();
  assert((await page.getByLabel("Work email").count()) === 0, "the agent's sign-in asks for a mobile number, not an email");
  await shot(page, "rep-sign-in");
  await hydrated(page.locator("#email"));
  await page.locator("#email").fill(MOBILE);
  await page.locator("#password").fill(TEMP);
  await page.locator("#password").press("Enter");
  await page.waitForURL(/\/rep\/pin/);
  await hydrated(page.locator("#current"));
  await page.locator("#current").fill(TEMP);
  await page.locator("#next").fill(OWN);
  await page.locator("#confirm").fill(OWN);
  await page.locator("#confirm").press("Enter");
  await page.waitForURL(/\/rep$/);
  assert(true, "they land on the rep app");

  step("On a phone's browser each staff app asks to be installed, once a day");
  for (const [path, app] of [["/rep", "HH Wholesale"], ["/team", "HH Team"], ["/pos", "till"]]) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" });
    const p = await c.newPage();
    await p.goto(`${BASE}${path}`);
    const sheet = p.getByTestId("install-now");
    await sheet.getByRole("heading", { name: new RegExp(app) }).waitFor();
    await sheet.getByRole("button", { name: "Not now" }).click();
    await p.reload();
    await p.waitForLoadState("networkidle");
    assert((await sheet.count()) === 0, `${path} asks to be installed, and "Not now" rests it`);
    await c.close();
  }

  step("The tour on first use, and Help");
  const tour = page.getByRole("dialog");
  await tour.getByRole("heading", { name: "Your day" }).waitFor();
  await shot(page, "rep-tour");
  await hydrated(tour.getByRole("button", { name: "Next" }));
  for (let i = 0; i < 5; i++) await tour.getByRole("button", { name: "Next" }).click();
  await tour.getByRole("heading", { name: "When something goes wrong" }).waitFor();
  await tour.getByRole("button", { name: "Close" }).click();
  await page.reload();
  await page.getByRole("link", { name: "Add a visit" }).waitFor();
  assert((await page.getByRole("dialog").count()) === 0, "the tour runs once on this phone");
  await page.getByRole("link", { name: "Help" }).click();
  await page.getByText("Check in and check out").click();
  await page.getByText("Tap Check out when you leave.").waitFor();
  await page.getByRole("link", { name: /^Email / }).waitFor();
  await hydrated(page.getByRole("button", { name: "Show the tour again" }));
  await page.getByRole("button", { name: "Show the tour again" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Skip" }).click();
  assert((await page.getByRole("dialog").count()) === 0, "Help has the steps, HQ's address and the tour again");
  await shot(page, "rep-help");
  await page.goto(`${BASE}/rep`);
  await shot(page, "rep-today-empty");

  step("The wholesale price list");
  await page.getByRole("link", { name: "Prices" }).click();
  await page.getByRole("heading", { name: "Wholesale prices" }).waitFor();
  const priceRows = page.getByTestId("rep-prices").getByRole("listitem");
  assert((await priceRows.count()) > 1 && /ex VAT/.test(await priceRows.first().textContent()), "every product shows its wholesale price");
  await shot(page, "rep-prices");
  await page.getByLabel("Find a product").fill("oil");
  await page.getByLabel("Find a product").press("Enter");
  await page.waitForURL(/q=oil/);
  assert(/oil/i.test(await priceRows.first().textContent()), "the list can be searched");
  await page.goto(`${BASE}/rep`);

  step("A visit to their customer: check in with the phone's position");
  await page.getByRole("link", { name: "Add a visit" }).click();
  await hydrated(page.getByRole("button", { name: "Start with this customer" }));
  await page.getByLabel("One of your customers").selectOption(account.id);
  await page.getByRole("button", { name: "Start with this customer" }).click();
  await page.waitForURL(/\/rep\/visits\/c[a-z0-9]{15,}$/);
  const visitId = page.url().split("/").pop();
  await hydrated(page.getByRole("button", { name: "Check in here" }));
  await page.getByRole("button", { name: "Check in here" }).click();
  const arrived = await until(async () => { const v = await one(`SELECT * FROM "TradeVisit" WHERE id = $1`, [visitId]); return v.arrivedAt ? v : null; });
  assert(arrived && Math.abs(arrived.arrivedLat - HERE.latitude) < 1e-4 && Math.abs(arrived.arrivedLng - HERE.longitude) < 1e-4 && arrived.arrivedAccM === 9, "the time and the phone's position are saved");
  await page.getByText("Checked in", { exact: true }).waitFor();

  step("Interest, need and quantities");
  await page.getByText("The shop and what it needs").click();
  await page.getByLabel("Who you saw").fill("Sam the buyer");
  await page.getByText("Wants to buy now").click();
  await page.getByLabel("What the shop needs").fill("CBD oils for the front counter");
  await page.locator("form", { has: page.getByLabel("Who you saw") }).getByRole("button", { name: "Save" }).click();
  await page.getByText("Saved", { exact: true }).waitFor();
  const saved = await one(`SELECT * FROM "TradeVisit" WHERE id = $1`, [visitId]);
  assert(saved.interest === "HOT" && saved.need === "CBD oils for the front counter" && saved.contactName === "Sam the buyer", "interest, need and contact are saved");
  await page.getByLabel("Find a product").fill("oil");
  await page.getByLabel("Find a product").press("Enter");
  await page.waitForURL(/q=oil/);
  await hydrated(page.getByRole("button", { name: "Save quantities" }));
  const first = page.locator('input[name^="qty:"]').first();
  const stepBy = Number((await first.getAttribute("step")) || 1);
  await first.fill(String(stepBy * 40));
  await page.getByRole("button", { name: "Save quantities" }).click();
  await page.getByText("Quantities saved").waitFor();
  const lines = (await one(`SELECT lines FROM "TradeVisit" WHERE id = $1`, [visitId])).lines;
  assert(lines.length === 1 && lines[0].qty === stepBy * 40, `the quantity is on the visit (${lines[0]?.qty})`);
  await page.getByText("Goods, ex VAT").first().waitFor();
  await shot(page, "rep-visit-quantities");

  step("The order");
  await hydrated(page.getByRole("button", { name: "Place the order" }));
  await page.getByLabel(/order number, if it has one/).fill(`PO-${run}`);
  await page.getByRole("button", { name: "Place the order" }).click();
  await page.waitForURL(/\/rep\/orders\/[a-z0-9-]+$/);
  const order = await one(`SELECT o.* FROM "TradeOrder" o JOIN "TradeVisit" v ON v."tradeOrderId" = o.id WHERE v.id = $1`, [visitId]);
  assert(order && order.repId === rep.id && order.tradeAccountId === account.id && order.status === "PENDING_PAYMENT" && order.reference === `PO-${run}`, `order ${order?.number} is the rep's, on the account, waiting for the EFT`);
  await page.getByText("The pro forma invoice was emailed to the shop").waitFor();
  await shot(page, "rep-order");
  await page.goto(`${BASE}/rep`);
  await page.getByText("Incentive this month, so far").waitFor();
  const incentive = async () => Number((await page.locator("section", { hasText: "Incentive this month" }).locator("p.font-display").textContent()).replace(/[^\d]/g, ""));
  assert((await incentive()) === 0, "an order that is not invoiced and paid earns no incentive yet");
  await shot(page, "rep-today");

  step("Check out");
  await page.goto(`${BASE}/rep/visits/${visitId}`);
  await hydrated(page.getByRole("button", { name: "Check out" }));
  await page.getByRole("button", { name: "Check out" }).click();
  assert(await until(async () => (await one(`SELECT "leftAt" FROM "TradeVisit" WHERE id = $1`, [visitId])).leftAt), "the check-out time is saved");

  step("A second order, picked up at a store");
  await page.goto(`${BASE}/rep/visits/new?account=${account.id}`);
  await hydrated(page.getByRole("button", { name: "Start with this customer" }));
  await page.getByRole("button", { name: "Start with this customer" }).click();
  await page.waitForURL(/\/rep\/visits\/c[a-z0-9]{15,}$/);
  const pickupVisit = page.url().split("/").pop();
  await hydrated(page.getByRole("button", { name: "Check in here" }));
  await page.getByRole("button", { name: "Check in here" }).click();
  await page.getByText("Checked in", { exact: true }).waitFor();
  await page.goto(`${BASE}/rep/visits/${pickupVisit}?q=oil`);
  await hydrated(page.getByRole("button", { name: "Save quantities" }));
  await page.locator('input[name^="qty:"]').first().fill(String(stepBy * 40));
  await page.getByRole("button", { name: "Save quantities" }).click();
  await page.getByText("Quantities saved").waitFor();
  await page.getByRole("heading", { name: "Stock in our stores" }).waitFor();
  await page.getByLabel(/Your discount on this order \(%\), up to 5%/).fill("5");
  await page.getByRole("button", { name: "Save quantities" }).click();
  assert(await until(async () => (await one(`SELECT "discountBps" FROM "TradeVisit" WHERE id = $1`, [pickupVisit])).discountBps === 500), "the rep's 5% is on the visit");
  await page.reload();
  await hydrated(page.getByRole("button", { name: "Place the order" }));
  await page.getByText("Picked up at one of your stores, paid there by card").click();
  const storeId = await page.getByLabel("Pickup store").inputValue();
  await page.getByRole("button", { name: "Place the order" }).click();
  await page.waitForURL(/\/rep\/orders\/[a-z0-9-]+$/);
  const picked = await one(`SELECT o.* FROM "TradeOrder" o JOIN "TradeVisit" v ON v."tradeOrderId" = o.id WHERE v.id = $1`, [pickupVisit]);
  assert(picked && picked.fulfilment === "COLLECT" && picked.storeId === storeId && picked.collectionCode && picked.repId === rep.id, `order ${picked?.number} is for pickup at the chosen store, with a collection code`);
  const pl = await one(`SELECT l."unitCents", v."priceCents" FROM "TradeOrderLine" l JOIN "Variant" v ON v.id = l."variantId" WHERE l."tradeOrderId" = $1`, [picked.id]);
  const rule = Math.round((pl.priceCents * 0.75) / 1.15);
  assert(pl.unitCents === Math.round(rule * 0.95) && picked.payMethod === "CARD" && picked.status === "PLACED", `priced at retail less 25%, ex VAT, less the rep's 5% (${pl.unitCents} from retail ${pl.priceCents}, ${picked.payMethod}, ${picked.status}); paid by card at the store`);
  await page.getByText(/Pickup at /).waitFor();

  step("A sale on the spot from the rep's own stock, paid in cash");
  const dcStore = await one(`SELECT s.id, s.name FROM "Store" s JOIN "TradeOrder" o ON o."storeId" = s.id WHERE o.id = $1`, [order.id]);
  await hq.goto(`${BASE}/hq/trade/reps`);
  const stock = hq.locator(`#stock-${rep.id}`);
  await hydrated(stock);
  await stock.selectOption(dcStore.id);
  await hq.locator("form", { has: stock }).getByRole("button", { name: "Save stock" }).click();
  await until(async () => (await repRow()).storeId === dcStore.id);
  assert(true, `HQ lets the rep sell from ${dcStore.name}`);
  await page.goto(`${BASE}/rep/visits/new?account=${account.id}`);
  await hydrated(page.getByRole("button", { name: "Start with this customer" }));
  await page.getByRole("button", { name: "Start with this customer" }).click();
  await page.waitForURL(/\/rep\/visits\/c[a-z0-9]{15,}$/);
  const spotVisit = page.url().split("/").pop();
  await hydrated(page.getByRole("button", { name: "Check in here" }));
  await page.getByRole("button", { name: "Check in here" }).click();
  await page.getByText("Checked in", { exact: true }).waitFor();
  await page.goto(`${BASE}/rep/visits/${spotVisit}?q=oil`);
  await hydrated(page.getByRole("button", { name: "Save quantities" }));
  await page.locator('input[name^="qty:"]').first().fill(String(stepBy * 40));
  await page.getByRole("button", { name: "Save quantities" }).click();
  await page.getByText("Quantities saved").waitFor();
  await hydrated(page.getByRole("button", { name: "Sell now from my stock" }));
  await page.getByLabel("How the shop pays").selectOption("CASH");
  await page.getByLabel(/I checked the ID/).check();
  await page.getByRole("button", { name: "Sell now from my stock" }).click();
  await page.waitForURL(/\/rep\/invoices\/[a-z0-9-]+$/);
  const sale = await one(`SELECT s.* FROM "Sale" s JOIN "TradeVisit" v ON v."saleId" = s.id WHERE v.id = $1`, [spotVisit]);
  const pay = await q(`SELECT method, "amountCents" FROM "Payment" WHERE "saleId" = $1`, [sale.id]);
  assert(sale.channel === "WHOLESALE" && sale.tradeAccountId === account.id && sale.storeId === dcStore.id && sale.staffId === rep.id && /^TI-/.test(sale.number) && pay.length === 1 && pay[0].method === "CASH" && pay[0].amountCents === sale.totalCents, `tax invoice ${sale.number} is posted from the rep's stock, paid in cash`);
  await page.getByRole("link", { name: `Tax invoice ${sale.number}` }).waitFor();
  const ex = sale.totalCents - sale.vatCents;
  const earns = (cents) => Math.round(cents * 0.05) + (cents >= 100_000 ? 50_000 : 0);
  const shows = async (cents, what) => {
    await page.goto(`${BASE}/rep`);
    await page.getByText("Incentive this month, so far").waitFor();
    const got = await incentive();
    assert([earns(cents), Math.round(earns(cents) / 100)].includes(got), `${what} (${got} for ${earns(cents)} cents)`);
  };
  await shows(ex, "the paid invoice earns the incentive");
  await page.getByText(/Cash you took this month/).waitFor();
  await shot(page, "rep-today");

  step("Goods damaged on arrival: the rep reports, HQ credits");
  await page.goto(`${BASE}/rep/invoices/${sale.id}`);
  await hydrated(page.getByRole("button", { name: "Send to HQ" }));
  await page.getByLabel("What happened").selectOption("DAMAGED");
  await page.getByLabel("What you saw").fill("Box crushed, bottles broken");
  await page.locator('input[name^="qty:"]').first().fill(String(stepBy * 10));
  await page.getByRole("button", { name: "Send to HQ" }).click();
  await page.getByText("Sent to HQ").waitFor();
  const claim = await one(`SELECT * FROM "TradeClaim" WHERE "saleId" = $1`, [sale.id]);
  assert(claim.status === "OPEN" && claim.kind === "DAMAGED" && claim.repId === rep.id && claim.lines[0].qty === stepBy * 10, "the claim waits for HQ");
  await shot(page, "rep-invoice-claim");
  await hq.goto(`${BASE}/hq/trade/claims`);
  const row = hq.locator("div.rounded-2xl", { hasText: sale.number }).last();
  await hydrated(row.getByRole("button", { name: /Approve and credit/ }));
  await shot(hq, "hq-claims");
  await row.getByRole("button", { name: /Approve and credit/ }).click();
  const decided = await until(async () => { const c = await one(`SELECT * FROM "TradeClaim" WHERE id = $1`, [claim.id]); return c.status === "APPROVED" ? c : null; });
  const credit = await one(`SELECT * FROM "Sale" WHERE id = $1`, [decided.creditSaleId]);
  const back = await q(`SELECT method, "amountCents" FROM "Payment" WHERE "saleId" = $1`, [credit.id]);
  assert(credit.kind === "REFUND" && credit.refundOfId === sale.id && credit.totalCents === -Math.round(sale.totalCents / 4) && decided.restocked === false && back[0]?.method === "CASH", `credit note ${credit.number} takes a quarter off the invoice, goods written off`);
  await shows(ex + (credit.totalCents - credit.vatCents), "the credit comes off the incentive");

  step("A shop without an account, with the location refused");
  await ctx.clearPermissions();
  await ctx.grantPermissions([]);
  const { page: denied } = { page: await (await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await ctx.storageState() })).newPage() };
  denied.setDefaultTimeout(45_000);
  await denied.goto(`${BASE}/rep/visits/new`);
  await hydrated(denied.getByRole("button", { name: "Start with this shop" }));
  await denied.getByLabel("Shop name").fill(PROSPECT);
  await denied.getByLabel("Town or suburb").fill("Hillcrest");
  await denied.getByRole("button", { name: "Start with this shop" }).click();
  await denied.waitForURL(/\/rep\/visits\/c[a-z0-9]{15,}$/);
  const prospectId = denied.url().split("/").pop();
  await hydrated(denied.getByRole("button", { name: "Check in here" }));
  await denied.getByRole("button", { name: "Check in here" }).click();
  await denied.getByRole("button", { name: "Check in here without a location" }).click();
  const noFix = await until(async () => { const v = await one(`SELECT * FROM "TradeVisit" WHERE id = $1`, [prospectId]); return v.arrivedAt ? v : null; });
  assert(noFix && noFix.arrivedLat == null && noFix.tradeAccountId == null && noFix.storeName === PROSPECT, `checked in with no location, as a shop without an account (${JSON.stringify(noFix && [noFix.arrivedLat, noFix.tradeAccountId, noFix.storeName])})`);
  await denied.getByText("An order needs an approved trade account").waitFor();
  await shot(denied, "rep-prospect");

  step("The rep sees the customer's month against its target");
  await page.goto(`${BASE}/rep/customers`);
  await page.getByText(/This month R[\d,]+ of R12,000 \(\d+%\) ex VAT/).waitFor();
  assert(true, "the customer's sales this month show against the target HQ set");
  await shot(page, "rep-customers");

  step("Who may open what");
  // HQ's layout shows anyone who isn't HQ a plain "for the HQ team" page; the rep app answers other roles with "not found".
  for (const path of ["/hq", "/hq/trade/visits", "/hq/trade/reps"]) {
    await page.goto(`${BASE}${path}`);
    await page.getByRole("heading", { name: "This page is for the HQ team" }).waitFor();
    assert((await page.getByRole("link", { name: "Back to my store" }).getAttribute("href")) === "/rep", `the rep cannot open ${path}`);
  }
  const { page: mgr } = await context({ viewport: { width: 390, height: 844 } });
  await demo(mgr, "manager.pta01@herbalholland.com", "/rep");
  await mgr.goto(`${BASE}/rep`);
  assert((await mgr.getByRole("navigation", { name: "Rep app" }).count()) === 0 && (await mgr.getByText("Today's visits").count()) === 0, "a store manager cannot open the rep app");

  step("HQ sees where the rep was");
  await hq.goto(`${BASE}/hq/trade/visits?rep=${rep.id}`);
  await hq.getByRole("link", { name: /-29\.77840, 30\.83690/ }).first().waitFor();
  await hq.getByText("No location", { exact: true }).waitFor();
  await hq.getByRole("link", { name: order.number }).waitFor();
  assert(true, "the visit log has the position, the visit without one and the order");
  await shot(hq, "hq-visit-log");
  await hq.goto(`${BASE}/hq/trade/reps`);
  await hq.getByRole("link", { name: NAME }).waitFor();
  await shot(hq, "hq-reps");

  if (problems.length) fail(problems.join("\n"));
  console.log("\nRep app journey passed.");
} catch (e) {
  console.error(`\n✗ ${current}: ${e.message}`);
  for (const c of browser.contexts()) for (const p of c.pages()) { console.error("  at", p.url()); await shot(p, "failed"); }
  process.exitCode = 1;
} finally {
  await db.query(`DELETE FROM "TradeTarget" WHERE id IN ($1, $2)`, targetIds).catch((e) => console.log("  ! cleanup (targets):", e.message));
  for (const t of targetsBefore) await db.query(`INSERT INTO "TradeTarget" (id, month, "tradeAccountId", "salesCents", orders, "newAccounts", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $7)`, [t.id, t.month, t.tradeAccountId, t.salesCents, t.orders, t.newAccounts, t.updatedAt]);
  const rep = await repRow().catch(() => null);
  if (rep) {
    const orders = (await q(`SELECT id FROM "TradeOrder" WHERE "repId" = $1`, [rep.id])).map((o) => o.id);
    await db.query(`DELETE FROM "TradeVisit" WHERE "repId" = $1`, [rep.id]);
    for (const id of orders) {
      await db.query(`DELETE FROM "TradeOrderLine" WHERE "tradeOrderId" = $1`, [id]);
      await db.query(`DELETE FROM "TradeOrder" WHERE id = $1`, [id]);
    }
    await db.query(`UPDATE "TradeAccount" SET "repId" = NULL WHERE "repId" = $1`, [rep.id]);
    await db.query(`DELETE FROM "TradeRepPlan" WHERE "repId" = $1`, [rep.id]);
    await db.query(`DELETE FROM "Session" WHERE "userId" = $1`, [rep.id]);
    await db.query(`DELETE FROM "User" WHERE id = $1`, [rep.id]);
  }
  await browser.close();
  await db.end();
}
