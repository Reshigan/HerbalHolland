import { chromium } from "playwright";
const BASE = "http://localhost:3000", S = "/store/PTA01";
const routes = [];
const sizes = { phone: [390, 844], tablet: [768, 1024], desktop: [1440, 900] };
const b = await chromium.launch();
const ctx0 = await b.newContext();
const p0 = await ctx0.newPage();
await p0.goto(`${BASE}/api/auth/demo?email=manager.pta01@herbalholland.com&next=${S}`);
const state = await ctx0.storageState();
// resolve one detail page per list
const detail = [];
for (const r of ["cash-ups", "customers", "events", "inventory", "loss-prevention", "orders", "purchasing", "reports", "returns", "stock-takes", "support", "trade"]) {
  let href;
  for (const q of ["", "?tab=all", "?status=all"]) { await p0.goto(`${BASE}${S}/${r}${q}`);
  href = await p0.evaluate((pre) => [...document.querySelectorAll("tr[data-href], a[href]")].map((a) => a.dataset.href || a.getAttribute("href")).find((h) => h && h.startsWith(pre) && h !== pre && !h.endsWith("/new")), `${S}/${r}/`); if (href) break; }
  if (href) detail.push(href.replace(S + "/", "").split("?")[0]);
}
for (const d of [...detail]) { if (d.startsWith("orders/")) detail.push(d + "/pick-list"); if (d.startsWith("cash-ups/")) detail.push(d + "/z-report"); }
const all = detail;
console.log("routes", all.length, detail.join(" "));
for (const [name, [w, h]] of Object.entries(sizes)) {
  const ctx = await b.newContext({ storageState: state, viewport: { width: w, height: h }, hasTouch: name !== "desktop" });
  const p = await ctx.newPage();
  for (const r of all) {
    const url = `${BASE}${S}${r ? "/" + r : ""}`;
    try { await p.goto(url, { waitUntil: "networkidle", timeout: 45000 }); } catch { console.log(name, r, "TIMEOUT"); continue; }
    const res = await p.evaluate((phone) => {
      const vw = document.documentElement.clientWidth;
      const hScroll = document.documentElement.scrollWidth - vw;
      const scrollAncestor = (el) => { for (let e = el.parentElement; e; e = e.parentElement) { const s = getComputedStyle(e); if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) return e !== document.documentElement && e !== document.body; } return false; };
      const over = [];
      for (const el of document.querySelectorAll("body *")) {
        if (el.closest("svg") && el.tagName !== "svg") continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.right > vw + 1 && !scrollAncestor(el)) over.push(`${el.tagName}.${String(el.className).slice(0, 40)} r=${Math.round(r.right)}`);
      }
      const small = [];
      if (phone) for (const el of document.querySelectorAll("a, button, input, select, [role=button]")) {
        const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
        if (!r.width || s.visibility === "hidden" || el.closest("table, p, nav[aria-label=Breadcrumb]")) continue;
        if (r.height < 40 || r.width < 24) small.push(`${el.tagName}"${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 20)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
      return { hScroll, over: over.slice(0, 4), small: [...new Set(small)].slice(0, 6), nSmall: small.length };
    }, name === "phone");
    const bad = res.hScroll > 0 || res.over.length || res.nSmall;
    if (bad) console.log(name, r || "home", JSON.stringify(res));
    if (bad || ["", "inventory", "orders", "finance"].includes(r)) await p.screenshot({ path: `test-results/bo-resp/${name}-${(r || "home").replaceAll("/", "_")}.png` });
  }
  await ctx.close();
}
await b.close();
