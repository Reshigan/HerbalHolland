// Previews the daily report (job `morning`) from a database without sending anything: the same code the job runs builds
// it, and local Chromium (Playwright) prints it, since Browser Rendering only exists inside a Cloudflare request.
//   DATABASE_URL=file:<a copy of the local D1 .sqlite> node --import tsx scripts/daily-report-preview.ts [outdir] [YYYY-MM-DD]
// The date is the morning the report goes out (it covers the day before); by default the day after the last sale.
// Writes report.html, report.pdf, page-01.png… (one per A4 page), email.html (the email as sent) and email.txt to outdir
// (default test-results/daily-report), and warns about any page whose content does not fit on A4. Read-only: use a copy of the database anyway, the seed truncates the original.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { db } from "@/server/db";
import { buildDailyReport } from "@/server/membership-digest";
import { EMAIL_LOGO_CID, EMAIL_LOGO_PNG } from "@/server/email-logo";

const out = resolve(process.argv[2] ?? "test-results/daily-report");
mkdirSync(out, { recursive: true });
const last = (await db.sale.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } }))?.createdAt ?? new Date();
// 05:00 SAST on the given morning, or the morning after the last sale.
const now = process.argv[3] ? new Date(`${process.argv[3]}T03:00:00Z`) : new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate() + 1, 3));
process.env.APP_URL = pathToFileURL(resolve("public")).href.replace(/\/$/, ""); // fonts from public/fonts/studio
const r = await buildDailyReport(now);
await db.$disconnect();

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 2 });
  writeFileSync(join(out, "report.html"), r.reportHtml); // opened from disk so the fonts under public/ load
  await page.goto(pathToFileURL(join(out, "report.html")).href, { waitUntil: "networkidle" });
  const chart = await page.$("#mail");
  if (chart) writeFileSync(join(out, "charts.png"), await chart.screenshot({ type: "png" }));
  await page.emulateMedia({ media: "print" });
  writeFileSync(join(out, "report.pdf"), await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true }));
  const pages = await page.$$("section.page");
  // A page whose content is taller than A4 is cut off in print: name it so it gets fixed.
  const over = await page.$$eval("section.page", (els) => els.map((el, i) => (el.scrollHeight > el.clientHeight + 1 ? `page ${i + 1} (${el.querySelector(".ti")?.textContent}) overflows by ${el.scrollHeight - el.clientHeight}px` : "")).filter(Boolean));
  for (const o of over) console.warn(o);
  for (const [i, el] of pages.entries()) await el.screenshot({ path: join(out, `page-${String(i + 1).padStart(2, "0")}.png`) });
  const email = r.emailHtml(chart ? "charts" : null).replaceAll("cid:charts", "charts.png").replaceAll(`cid:${EMAIL_LOGO_CID}`, `data:image/png;base64,${EMAIL_LOGO_PNG}`);
  writeFileSync(join(out, "email.html"), email);
  writeFileSync(join(out, "email.txt"), `Subject: ${r.subject}\n\n${r.text}`);
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await phone.goto(pathToFileURL(join(out, "email.html")).href, { waitUntil: "networkidle" });
  await phone.screenshot({ path: join(out, "email-phone.png"), fullPage: true });
  console.log(`${r.subject}\n${pages.length} pages → ${out}`);
} finally {
  await browser.close();
}
