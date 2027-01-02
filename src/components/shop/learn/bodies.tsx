// Learn article bodies. Plain, factual editorial: general information, not medical
// or legal advice. Copy follows the brand rules: adults 18+, no medical claims.
import Link from "next/link";
import { AlertTriangle, Baby, Car, CheckCircle2, Clock, FileCheck2, FlaskConical, IdCard, Lock, Pill, ScanLine, Stethoscope, Wine } from "lucide-react";
import { TIERS, fmtPoints, tierPerks } from "@/lib/loyalty-rules";
import { deliveryLive } from "@/server/payments";
import { WeeklyBody } from "./weekly";
import { zarWhole } from "@/lib/money";
import { fmtDay, num } from "@/lib/format";
import type { Settings } from "@/server/settings";
import type { launchState } from "@/server/launch";

export type Launch = Awaited<ReturnType<typeof launchState>>;

// ── Editorial primitives ─────────────────────────────────────────────────────
export function H2({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-14 font-display text-2xl font-semibold tracking-tight text-white sm:text-[1.75rem]">{children}</h2>;
}
export function P({ children }: { children: React.ReactNode }) {
  return <p className="mt-5 text-[1.07rem] leading-[1.8] text-ink-300">{children}</p>;
}
function Pull({ children, by }: { children: React.ReactNode; by?: string }) {
  return (
    <figure className="my-12 border-l-4 border-brand-500 pl-6">
      <blockquote className="font-display text-2xl font-light leading-snug text-white sm:text-3xl">{children}</blockquote>
      {by && <figcaption className="mt-3 text-sm text-ink-400">{by}</figcaption>}
    </figure>
  );
}
function Fact({ title, children, tone = "brand" }: { title: string; children: React.ReactNode; tone?: "brand" | "warn" }) {
  return (
    <aside className={`my-10 rounded-3xl border p-6 ${tone === "warn" ? "border-amber-500/35 bg-amber-500/[0.07]" : "border-brand-500/30 bg-brand-500/[0.06]"}`}>
      <div className={`eyebrow ${tone === "warn" ? "text-amber-100" : "text-brand-400"}`}>{title}</div>
      <div className="mt-3 space-y-3 text-[0.98rem] leading-relaxed text-ink-200">{children}</div>
    </aside>
  );
}
function Steps({ items }: { items: { icon: React.ReactNode; title: string; body: React.ReactNode }[] }) {
  return (
    <ol className="my-10 space-y-4">
      {items.map((s, i) => (
        <li key={s.title} className="flex gap-4 hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-5">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-500/10 text-brand-400">{s.icon}</span>
          <div>
            <div className="text-xs font-semibold text-ink-450">Step {i + 1}</div>
            <div className="mt-0.5 font-display text-lg font-semibold text-white">{s.title}</div>
            <div className="mt-1 text-[0.98rem] leading-relaxed text-ink-300">{s.body}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}
function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="my-10 overflow-x-auto rounded-2xl border border-ink-800">
      <table className="w-full text-left text-sm">
        <thead className="bg-ink-900 text-xs text-ink-400">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-4 py-3 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-ink-800">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className="px-4 py-3 align-top text-ink-200">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <Link href={href} className="font-semibold text-brand-400 underline decoration-brand-500/40 underline-offset-4 hover:decoration-brand-400">
    {children}
  </Link>
);

// ── Articles ─────────────────────────────────────────────────────────────────
function Heritage({ medical }: { medical: boolean }) {
  return (
    <>
      <P>
        Long before a Dutch coffee-shop menu listed them, Southern Africa&apos;s landraces were being shaped by the people who grew them, selected season after season on the hillsides of KwaZulu-Natal, the highlands of Eswatini, the lakeshore plains of Malawi and the steep valleys of the Wild Coast. A landrace is a local variety that has adapted to its place over generations: the soil, the sun, the rain and the hands that kept its seed.
      </P>
      <P>Herbal Holland exists because of that story. Our name nods to Amsterdam, where many of these cultivars became famous; our roots are here.</P>
      <H2>Durban Poison: the one that travelled</H2>
      <P>
        From the hills behind Durban, Durban Poison left South Africa in the 1970s, when seeds were carried to the United States and on to Amsterdam&apos;s seed banks. It went on to become a global benchmark.
      </P>
      <H2>Swazi Gold and Malawi Gold</H2>
      <P>
        Swazi Gold comes from the Eswatini highlands, where it was traditionally dried in the sun on the mountain slopes, which gives it the golden colour in its name. Malawi Gold, from around Salima, is famously patient: it can take around 120 days to flower, and was traditionally wrapped in maize leaves.
      </P>
      <Pull>A landrace is a library. Every seed carries a season&apos;s worth of decisions made by the people who grew it.</Pull>
      <H2>Mpondo Gold and the Wild Coast</H2>
      <P>
        Pondoland, on the Eastern Cape&apos;s Wild Coast, has one of the country&apos;s oldest growing traditions. Some growers believe Durban Poison itself partly descends from Mpondo lines.
      </P>
      {medical ? (
        <Fact title="Where the law allows">
          <p>
            Licensed cannabis is supplied only through lawful channels. Today that means registered patients with a SAHPRA authorisation, through an authorised dispenser in our <A href="/dispensary">dispensary</A>.
          </p>
        </Fact>
      ) : (
        <Fact title="How we sell">
          <p>
            Herbal Holland is for members aged 18 and over. We check your ID, and there is a daily limit for each member. <A href="/learn/is-cannabis-legal-in-south-africa">See how shopping with us works</A>.
          </p>
        </Fact>
      )}
    </>
  );
}

function LabResults() {
  return (
    <>
      <P>
        A certificate of analysis (a COA) is a laboratory&apos;s report on one batch of a product: what it measured and what it screened for. If you&apos;re handed one, here&apos;s how to read it.
      </P>
      <Steps
        items={[
          { icon: <ScanLine className="h-5 w-5" />, title: "Find the batch code", body: "A COA names the batch it covers. Check that code against the one printed on the label of the product in your hand." },
          { icon: <FlaskConical className="h-5 w-5" />, title: "Check the potency", body: "THC and CBD are shown as a percentage by weight. For dried flower that's the share of the flower's mass; for oils, look at the milligrams per pack and per serving on the product page." },
          { icon: <CheckCircle2 className="h-5 w-5" />, title: "Read the safety panels", body: "Each panel shows PASS, FAIL or Not applicable. PASS means the lab measured the substance below its action limit." },
        ]}
      />
      <H2>The safety panels, one by one</H2>
      <Table
        head={["Panel", "What it looks for", "Why it matters"]}
        rows={[
          ["Microbials", "Moulds, yeasts and bacteria such as E. coli and Salmonella", "Plant material can pick up microbes while growing, drying or storing."],
          ["Pesticides", "Residues from crop protection products", "What's sprayed on a crop can stay on it."],
          ["Heavy metals", "Lead, cadmium, arsenic and mercury", "Plants take up metals from soil and water."],
          ["Mycotoxins", "Toxins from moulds, e.g. aflatoxins and ochratoxin A", "Produced when material is stored in damp conditions."],
          ["Residual solvents", "Left-over extraction solvents", "Only relevant for extracts. Flower shows Not applicable."],
        ]}
      />
      <H2>Terpenes: the aroma profile</H2>
      <P>
        Terpenes are the aromatic compounds that give each cultivar its smell: citrusy limonene, peppery caryophyllene, piney pinene, earthy myrcene. The COA shows the main terpenes measured in the batch as a percentage by weight. Two batches of the same product can differ a little: that&apos;s a natural product.
      </P>
      <H2>Status: released, on hold, recalled</H2>
      <P>
        Only batches marked <strong className="text-white">Released</strong> are sold. If a batch is placed <strong className="text-white">on hold</strong> (for example while a question about it is checked) or <strong className="text-white">recalled</strong>, the batch page says so at the top in plain language, and our tills block it automatically.
      </P>
      <Fact title="Red flags anywhere you shop" tone="warn">
        <p>No batch code, no lab name, results that are suspiciously round, or a certificate that can&apos;t be traced back to the product in your hand. If something doesn&apos;t add up, ask. A good retailer will show you.</p>
      </Fact>
    </>
  );
}

function Schedule0() {
  return (
    <>
      <P>
        In South Africa, CBD (cannabidiol) is a scheduled substance under the Medicines and Related Substances Act. A 2020 government notice (GN 586 of 22 May 2020) created a narrow route for everyday CBD products to be sold over the counter as <strong className="text-white">Schedule 0</strong>. That&apos;s the route every CBD wellness product on our shelves follows.
      </P>
      <H2>The Schedule 0 rules, in plain English</H2>
      <Table
        head={["Rule", "The limit", "Where you'll see it"]}
        rows={[
          ["CBD per sales pack", "No more than 600 mg", "“CBD per pack” on every product page"],
          ["Daily serving", "No more than 20 mg of CBD a day", "“Maximum daily serving” on every product page"],
          ["Claims", "Only general health enhancement, health maintenance or relief of minor symptoms", "“Approved claims” and nothing else"],
          ["THC in consumables", "No more than 0.001%", "The THC line on the product page"],
        ]}
      />
      <P>
        There&apos;s also a separate route for processed products made from cannabis plant material with no more than 0.0075% CBD. Anything outside these limits is a Schedule 4 medicine and can&apos;t be sold over the counter.
      </P>
      <H2>Why our claims are so modest</H2>
      <P>
        Schedule 0 CBD can&apos;t claim to treat, cure or prevent any condition, and we don&apos;t. Each product carries only a short list of approved, low-risk claims such as &ldquo;Supports everyday calm&rdquo;, and our own copy is screened against the advertising code before it&apos;s published. If you see a CBD product anywhere promising to fix a medical condition, take that as a warning sign.
      </P>
      <Fact title="Good practice">
        <p>Start with less than the maximum daily serving and don&apos;t exceed it. If you&apos;re pregnant, breastfeeding or take other medication, speak to a pharmacist or doctor before using CBD. We sell CBD to adults 18+ only. That&apos;s our policy, even though Schedule 0 sets no minimum age.</p>
      </Fact>
      <H2>And hemp?</H2>
      <P>
        Since the Plant Improvement Act 2018 came into force in December 2025, hemp is defined as plant material with no more than 2% THC. Our hemp range is cosmetic (cold-pressed seed oil and creams for skin), and every product lists its legal basis on the page.
      </P>
      <p className="mt-10 text-sm text-ink-450">This is general information, not legal or medical advice. Regulations change; we update our range and this guide when they do.</p>
    </>
  );
}

function Section21() {
  return (
    <>
      <P>
        Cannabis products containing THC are medicines in South Africa. They can be supplied to a patient on a <strong className="text-white">Section 21 authorisation</strong> from the South African Health Products Regulatory Authority (SAHPRA). This guide explains how that works at Herbal Holland. It&apos;s general information, not medical advice: medical decisions are always between you and your doctor.
      </P>
      <H2>What is a Section 21 authorisation?</H2>
      <P>
        Section 21 of the Medicines and Related Substances Act allows SAHPRA to authorise the sale of a medicine that isn&apos;t registered, for a specific patient. The application is made by a registered medical practitioner. The authorisation names the patient, the product (or type of product), the quantity and the period it&apos;s valid for.
      </P>
      <Steps
        items={[
          { icon: <Stethoscope className="h-5 w-5" />, title: "You and your doctor decide", body: "Your doctor assesses whether a cannabis medicine is appropriate for you." },
          { icon: <FileCheck2 className="h-5 w-5" />, title: "Your doctor applies to SAHPRA", body: "The application is patient-specific. SAHPRA issues the authorisation with a scope, a quantity and a validity period." },
          { icon: <IdCard className="h-5 w-5" />, title: "Register it with us, once", body: "Bring the authorisation and your ID to a Herbal Holland store with a dispensary. An authorised dispenser verifies it and links it to your Rewards profile." },
          { icon: <Pill className="h-5 w-5" />, title: "Order and collect", body: "Sign in to see the dispensary, order within your authorised monthly quantity, and collect in store. Medicines are handed over by an authorised dispenser after an ID check." },
        ]}
      />
      <H2>What we record, and what we don&apos;t</H2>
      <P>
        We keep only what we need to dispense lawfully: the authorisation number, the prescriber and their HPCSA registration number, the authorised scope, the validity period and the monthly quantity. We deliberately <strong className="text-white">don&apos;t</strong> record your diagnosis or condition: health information is special personal information under POPIA, and we don&apos;t need it.
      </P>
      <Fact title="How the dispensary is different">
        <p>• Medicines are never listed publicly, never promoted, never discounted and never earn points, because the Medicines Act prohibits incentives on medicines.</p>
        <p>• They&apos;re collect-only: no courier or same-day delivery.</p>
        <p>• Your authorised monthly quantity is tracked across every store and online, on a rolling 30-day basis.</p>
      </Fact>
      <H2>Questions</H2>
      <P>
        Our authorised dispensers are happy to talk you through the process in private. <A href="/stores">Find your nearest store</A>, or if you&apos;re already registered, <A href="/dispensary">open the dispensary</A>.
      </P>
    </>
  );
}

function Responsible({ medical }: { medical: boolean }) {
  const rules = [
    { icon: <IdCard className="h-5 w-5" />, title: "Adults 18+ only", body: medical ? "We check ID at every collection and delivery, and we sell only to adults 18+, never on behalf of someone younger." : "We check your ID before we hand anything over. We sell only to adults 18+, and never to someone buying for a younger person." },
    { icon: <Baby className="h-5 w-5" />, title: "Lock it away from children and pets", body: "Keep products in their child-resistant packaging, out of sight and out of reach. Edibles can look like ordinary sweets, so store them separately from food." },
    { icon: <Car className="h-5 w-5" />, title: "Never drive or operate machinery", body: "Don't drive, cycle or operate machinery after using cannabis products that contain THC. Plan your journey home first." },
    { icon: <Clock className="h-5 w-5" />, title: "Start low, go slow", body: "Effects can take up to two hours with edibles. Start with a small amount and wait before taking more." },
    { icon: <Wine className="h-5 w-5" />, title: "Don't mix", body: "Combining cannabis with alcohol or other substances increases the risks. Keep it simple." },
    { icon: <Lock className="h-5 w-5" />, title: "Private use, private places", body: medical ? "Private adult use is decriminalised in South Africa; public use and supplying others are not. Know the law where you are." : "What you buy from us is for your own use, in private. Please don't use it in public places, and don't pass it on to anyone else." },
  ];
  return (
    <>
      <P>These are the basics we ask every member to live by.</P>
      <ul className="my-10 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {rules.map((r) => (
          <li key={r.title} className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-5">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-brand-500/10 text-brand-400">{r.icon}</span>
            <h3 className="mt-4 font-display text-lg font-semibold text-white">{r.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-ink-300">{r.body}</p>
          </li>
        ))}
      </ul>
      <H2>Pregnancy, medication and health</H2>
      <P>If you&apos;re pregnant, breastfeeding, taking medication or managing a health condition, speak to a doctor or pharmacist before using any cannabis or CBD product.</P>
      <Fact title="If you need support" tone="warn">
        <p>
          If cannabis use is causing problems for you or someone close to you, help is available. The South African Depression and Anxiety Group (
          <a href="https://www.sadag.org" rel="noopener noreferrer" className="font-semibold text-white underline">SADAG</a>) supports people with mental health and substance use concerns, and your doctor or clinic can refer you to local support services.
        </p>
        <p className="flex items-center gap-2 text-sm text-amber-100">
          <AlertTriangle className="h-4 w-4 shrink-0" /> In an emergency, call 10177 or 112 from a mobile phone.
        </p>
      </Fact>
    </>
  );
}

function Points({ settings }: { settings: Settings }) {
  const l = settings.loyalty;
  const medical = settings.compliance.thcMode === "MEDICAL";
  return (
    <>
      <P>
        Herbal Holland Rewards is free and works the same in every store and online. You earn points on what you spend, and you can use them towards a future purchase.
      </P>
      <H2>Earning</H2>
      <P>
        Every member gets an instant price: a percentage off at the till and online, set by your tier. On top of that you earn {l.earnPer100} points for every R100 you pay, rounded down. Points are earned on the amount you actually pay, not on points you spend. From time to time, a promotion multiplies the points you earn.
      </P>
      <Table
        head={["Tier", "Reach it by spending", "Instant saving", "Also"]}
        rows={TIERS.map((t) => [
          <span key="n" className="font-semibold text-white">{t.name}</span>,
          t.minCents ? `${zarWhole(t.minCents)} in 12 months` : "Joining",
          <span key="s" className="font-semibold text-brand-300">{l.tierSavingsPct[t.key]}% off</span>,
          tierPerks(t.key, deliveryLive()).join(" · "),
        ])}
      />
      <P>Each tier keeps the perks of the tiers below it. Tiers follow your rolling 12-month spend and are reviewed with every purchase, so they go up the moment you qualify.</P>
      <H2>Spending</H2>
      <P>
        Use points from {fmtPoints(l.minRedeem)}, for up to {l.maxRedeemPct}% of an order. At the till, just say you&apos;d like to use them; online, tick &ldquo;Use my points&rdquo; at checkout.
      </P>
      <H2>Bonuses</H2>
      <ul className="my-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          [fmtPoints(l.signupBonus), "when you join"],
          [fmtPoints(l.birthdayBonus), "on your birthday"],
          [fmtPoints(l.referralBonus), "each, when a friend you invite makes their first purchase"],
        ].map(([v, t]) => (
          <li key={t} className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-5">
            <div className="font-display text-3xl font-semibold text-white">{v}</div>
            <div className="mt-1 text-sm text-ink-400">{t}</div>
          </li>
        ))}
      </ul>
      <Fact title="The small print, kept small">
        {medical ? (
          <p>• Medicines supplied on a SAHPRA authorisation don&apos;t get member prices, earn points or carry discounts, because the Medicines Act prohibits incentives on medicines.</p>
        ) : (
          <>
            <p>• CBD supplements don&apos;t get member prices or earn points, and points can&apos;t be used on them.</p>
            <p>• Member and card discounts don&apos;t apply to sale or combo items.</p>
          </>
        )}
        <p>• Points are personal and can&apos;t be exchanged for cash.</p>
        <p>• Returns reverse the points earned on the returned items.</p>
      </Fact>
      <P>
        Ready? <A href="/club/join">Join free</A>. It takes about a minute.
      </P>
    </>
  );
}

function Accessories() {
  return (
    <>
      <P>
        Good accessories last for years if you look after them, and most of that care takes a few minutes with things you already have at home: warm water, coarse salt, isopropyl alcohol from the pharmacy aisle, a soft brush and a clean cloth. Here is how we look after our own.
      </P>
      <H2>Glass</H2>
      <P>
        Glass is easiest to clean little and often, before residue sets. Rinse it with warm (not boiling) water after use. For a deeper clean, seal it in a zip-lock bag with isopropyl alcohol and a spoonful of coarse salt, shake gently for a minute or two, then rinse thoroughly with warm water and leave it to dry completely before you use it again.
      </P>
      <Fact title="Go gently with glass" tone="warn">
        <p>• Never pour boiling water onto cold glass, or cold water onto hot glass: sudden temperature changes crack it.</p>
        <p>• Isopropyl alcohol is flammable. Rinse it all away and let the piece dry before any flame comes near it.</p>
      </Fact>
      <H2>Grinders</H2>
      <P>
        A grinder that sticks usually just needs clearing. Pop it in the freezer for half an hour so the residue goes brittle, then brush the teeth and the screen with a soft, dry brush. Metal grinders can then be soaked in isopropyl alcohol, rinsed and dried; wipe wooden and acrylic ones instead, because soaking warps wood and clouds acrylic. Put the pieces back together only when they are completely dry.
      </P>
      <H2>Papers, cones and filters</H2>
      <P>Keep them flat, sealed and dry. Humidity is what ruins them, so a drawer is better than a bathroom shelf, and the original packet or a small tin keeps them from creasing.</P>
      <H2>Storage</H2>
      <Steps
        items={[
          { icon: <Lock className="h-5 w-5" />, title: "Airtight and opaque", body: "A sealed, opaque container keeps out air, light and moisture, which are what make things go stale." },
          { icon: <Clock className="h-5 w-5" />, title: "Cool, dry and steady", body: "Away from windows, stoves and the car's dashboard: heat and sunlight age everything faster." },
          { icon: <Baby className="h-5 w-5" />, title: "Out of reach", body: "Locked or on a top shelf, away from children and pets, and clearly labelled." },
        ]}
      />
      <H2>Sharing</H2>
      <P>Keep your own mouthpiece, or wipe one with an alcohol swab between people. It is simple hygiene, the same as you would with a water bottle.</P>
      <P>
        Need a replacement part, a new grinder or a storage tin? Ask in any <A href="/stores">Herbal Holland store</A>. Our accessories are for adults 18+.
      </P>
    </>
  );
}

function CannabisLaw() {
  return (
    <>
      <P>
        Short answer: an adult may use and grow cannabis privately, but buying and selling it is still closed in South Africa, apart from medicines on a doctor&apos;s authorisation. CBD and hemp sit under their own rules. Here&apos;s how the pieces fit, as the law stands in October 2026.
      </P>
      <H2>Private use: the 2018 judgment and the 2024 Act</H2>
      <P>
        In September 2018 the Constitutional Court found that an adult using, possessing or growing cannabis in private, for their own use, may not be prosecuted for it. Parliament followed with the <strong className="text-white">Cannabis for Private Purposes Act 7 of 2024</strong>, signed in May 2024. It protects private use and cultivation by adults and opens a route to expunge old convictions for those acts.
      </P>
      <P>
        The everyday limits (how much an adult may keep at home or carry, and how many plants) are set by regulations. The Department of Justice published draft regulations for comment in February 2026; until the final regulations are gazetted, any figures you read are proposals, not law.
      </P>
      <H2>What&apos;s still not allowed</H2>
      <Table
        head={["", "Where it stands"]}
        rows={[
          ["Buying or selling cannabis with THC", "Not allowed. There is no retail, club or dispensary licence for recreational cannabis in South Africa."],
          ["Medicinal cannabis", "Only on a doctor's SAHPRA authorisation (Section 21), dispensed by an authorised dispenser."],
          ["Use in public", "Not allowed."],
          ["Driving after using", "Never. It's illegal and dangerous."],
        ]}
      />
      <H2>CBD and hemp</H2>
      <P>
        CBD wellness products are sold over the counter under <A href="/learn/cbd-schedule-0">Schedule 0</A>: no more than 600 mg per pack and 20 mg a day, with only modest claims. Hemp (plant material with no more than 2% THC) has been regulated under the Plant Improvement Act since December 2025.
      </P>
      <H2>What this means at Herbal Holland</H2>
      <Fact title="How we work">
        <p>We&apos;re for adults 18+. Our online shop is for members, and in store you can also buy without joining. We sell CBD wellness under Schedule 0, hemp skin care, accessories, grow gear and apparel. Licensed medicines are supplied only to registered patients with a valid SAHPRA authorisation, by an authorised dispenser (see <A href="/learn/section-21">Section 21</A>). We don&apos;t sell cannabis for recreational use, because the law doesn&apos;t allow anyone to.</p>
      </Fact>
      <p className="mt-10 text-sm text-ink-450">This is general information, not legal advice. The regulations under the 2024 Act were still in draft when this was written; we update this guide when they change.</p>
    </>
  );
}

/** Adult use: the same URL describes how the store works, and says nothing about the law. */
function HowWeWork({ settings, payInStore }: { settings: Settings; payInStore: boolean }) {
  const { minAge, dailyLimitGrams } = settings.compliance;
  return (
    <>
      <P>
        Herbal Holland is a store for adults aged {minAge} and over. Members order in the app and get member prices and points; in store, you can also buy without joining. This guide explains how both work.
      </P>
      <H2>Who can shop</H2>
      <P>
        You need to be {minAge} or older. To order in the app you need to be a member: joining is free and takes about a minute. We check your ID before your first order, and we may ask to see it again when you collect.
      </P>
      <P>
        Rather not join? Come to any store, give your name at the till and show your ID. A phone number is optional: it lets us reach you if a product is recalled. You pay the standard price and earn no points.
      </P>
      <Steps
        items={[
          { icon: <IdCard className="h-5 w-5" />, title: "Join and show your ID", body: "Join in the app or at any store. We check your ID once, before your first order." },
          {
            icon: <ScanLine className="h-5 w-5" />,
            title: "Order in the app",
            body: payInStore ? "Choose your store and place your order in the app. You don't pay in the app." : "Choose your store and place your order in the app. The checkout shows how you can pay and how you can get your order.",
          },
          {
            icon: <CheckCircle2 className="h-5 w-5" />,
            title: "Collect in store",
            body: payInStore ? "We tell you when your order is ready. Bring your ID, pay at the counter and collect it." : "We tell you when your order is ready. Bring your ID when you collect.",
          },
        ]}
      />
      <H2>The daily limit</H2>
      <P>
        There is a daily limit on THC products for each person: {dailyLimitGrams}g a day. The app and the till both count it, so an order that would go over the limit can&apos;t be placed.
      </P>
      <H2>At a glance</H2>
      <Table
        head={["", "How it works"]}
        rows={[
          ["Who can buy", `Adults aged ${minAge} and over: members in the app and in store, anyone else in store.`],
          ["ID", "Checked before your first order and when you collect, and at the till if you buy without joining."],
          ["THC products", `Collected in store, within the daily limit of ${dailyLimitGrams}g per person.`],
          ["Who it is for", "You. What you buy is for your own use, so please don't buy for anyone else or pass it on."],
        ]}
      />
      <H2>Member prices and points</H2>
      <P>
        Members pay a member price and earn points. CBD supplements are the exception: they get no member price and earn no points. Member and card discounts also don&apos;t apply to sale or combo items. <A href="/learn/points">How Rewards points work</A>.
      </P>
      <Fact title="Use it sensibly">
        <p>
          Keep every product locked away and out of reach, and never drive after using a product that contains THC. Our <A href="/learn/responsible-use">responsible use guide</A> has the basics.
        </p>
      </Fact>
      <p className="mt-10 text-sm text-ink-450">This guide describes how our stores work. It is not legal advice.</p>
    </>
  );
}

function KznStores({ launch }: { launch: Launch }) {
  return (
    <>
      <P>
        Herbal Holland is Dutch heritage with its feet in KwaZulu-Natal soil. We&apos;re a store for adults 18+: CBD wellness, hemp skin care, accessories, grow gear and apparel, with people behind the counter who know the shelf.
      </P>
      <H2>Where we are</H2>
      <Table
        head={["Store", "Address", ""]}
        rows={[
          [<A key="p" href="/stores/pietermaritzburg">Pietermaritzburg</A>, "575 Chota Motala Road, Raisethorpe", "Trading now"],
          [<A key="b" href="/stores/bluff">Bluff, Durban</A>, "208 Tara Road, Bluff", "Trading now"],
          [<A key="hc" href="/stores/hillcrest">Hillcrest</A>, "Shop 10B, Christians Village Shopping Centre, cnr Old Main Road and Inanda Road", "Trading now"],
          [<A key="ht" href="/stores/hilton">Hilton</A>, "Shop 14, Hilton Village Centre, Hilton Avenue", "Trading now"],
        ]}
      />
      <P>Each store&apos;s page has its hours, directions and what&apos;s in stock.</P>
      <H2>Free to join, and worth it</H2>
      <P>
        Members of Herbal Holland Rewards get member prices, earn points and can order in the app. You can also buy in store without joining: give your name and show your ID. Joining takes about a minute: your mobile number, a one-time code, your name and your date of birth. We check your ID once, before your first order in the app or at your first store visit. <A href="/club/join">Join free</A>.
      </P>
      {launch.preLaunch && launch.at && (
        <>
          <H2>Founding Members</H2>
          <P>
            The first {num(launch.foundingCap)} people to join before {fmtDay(launch.at)} each get a numbered Founding card. Numbers go out in joining order, and yours never changes.
          </P>
        </>
      )}
      <p className="mt-10 text-sm text-ink-450">Adults 18+ only. Keep every product locked away and out of reach.</p>
    </>
  );
}

/** `payInStore`: online payment is off, so orders are paid and collected in store (the default: never promise more). */
export function ArticleBody({ slug, settings, launch, payInStore = true }: { slug: string; settings: Settings; launch: Launch; payInStore?: boolean }) {
  // The THC mode: the patient, prescriber and medicine wording is for medical mode only.
  const medical = settings.compliance.thcMode === "MEDICAL";
  switch (slug) {
    case "heritage-landraces":
      return <Heritage medical={medical} />;
    case "reading-lab-results":
      return <LabResults />;
    case "cbd-schedule-0":
      return <Schedule0 />;
    case "section-21":
      return medical ? <Section21 /> : null;
    case "responsible-use":
      return <Responsible medical={medical} />;
    case "points":
      return <Points settings={settings} />;
    case "caring-for-accessories":
      return <Accessories />;
    case "is-cannabis-legal-in-south-africa":
      return medical ? <CannabisLaw /> : <HowWeWork settings={settings} payInStore={payInStore} />;
    case "kwazulu-natal-stores":
      return <KznStores launch={launch} />;
    default:
      return <WeeklyBody slug={slug} launch={launch} medical={medical} />;
  }
}
