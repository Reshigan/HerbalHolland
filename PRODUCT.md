# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

Installable PWAs (Rewards, Till, Back office) served from one Next.js app; a native wrapper does not change the design language.

## Users

No surface outranks another; each is judged on its own users and situation.

- **Members and patients** (adults 18+): browse, buy for click & collect or delivery, and carry the Herbal Holland Rewards card on their phone. Patients with an active SAHPRA authorisation also see the dispensary.
- **Member advisors and dispensers**: sell at the counter on a phone or tablet till, tap on glass or Yoco card machine, often under queue pressure and sometimes offline.
- **Store managers and franchise owners**: run stock, staff, cash-ups, purchasing and franchise statements in the store back office.
- **Head office and area managers**: run the network (pricing, deals, marketing, compliance, reports) in the HQ console; area managers see their region only.
- **Owners, their accountants and HQ finance**: keep the books per company (general ledger, VAT201, bank matching, month-end locks).
- **Trade buyers** (pharmacies, retailers, cafés, practices): order wholesale on account through the trade portal.
- **Shoppers in store**: read the menu board on store TVs.
- **Public, press, partners and job seekers**: visit the corporate site herbalholland.com.

## Product Purpose

One platform for a multi-owner cannabis and wellness retail network in South Africa, built to run about 1,000 franchise stores: point of sale, inventory, store-to-store trading, finance and franchise settlement, the books, one national e-commerce brand, wholesale, Rewards loyalty, marketing, an HQ console and a reports centre. Success is a network where every store, owner and member works from the same system, and compliance holds without anyone having to remember it.

## Positioning

**Dutch heritage. African soil.** A members-only cannabis and wellness network in South Africa, with one platform running every franchise store (till, stock, books, shop and Rewards) and compliance built into every part: SAHPRA medical mode by default (switchable to adult-use), licence gating per store, Schedule 0 CBD limits, Medicines Act s18A incentive exclusions and POPIA consent.

## Operating Context

- Members-only selling: every member accepts versioned membership terms; sign-up is by phone and SMS code.
- The shop and Rewards are app-only in a browser (install screen) apart from exempt pages (sign-up, legal, batch certificates, order pages).
- Tills pair to a store, open with staff PINs, run shifts and Z-reports, and keep selling offline with idempotent sync.
- Click & collect is usually ready within two hours; non-medicinal items ship nationwide by courier.
- Money is ZAR; retail prices are VAT-inclusive, wholesale and cost VAT-exclusive; dates in SAST.
- Store TVs show the menu board at 16:9.
- Social posts go out from the platform and are screened so the brand never sells cannabis or CBD on social.

## Capabilities and Constraints

- Surfaces: storefront + Rewards PWA, dispensary, POS, store back office, HQ console, the books, trade portal, reports centre, menu boards, brand book (`/brand`), public documents (tax invoice, batch lab results, unsubscribe), and the corporate site in `sites/herbalholland.com` (its own Worker; no franchise page or enquiry form).
- Rewards: free national membership, tiers Seed 3% to Harvest 10%, 1 point = R1, birthday and referral rewards, Founding Members, drops with tier early access, events with QR tickets.
- Scale: consumer pages stay light at 1,000 stores; every list paginates; reports read rollups.
- Compliance is data-driven and must never be bypassed in UI code. No incentives on medicines; CBD claims only from the approved list.
- No Apple/Google Wallet pass: the owner declined it (2026-12-02). The Rewards card lives in the app.

## Brand Commitments

- Name: Herbal Holland; loyalty programme: Herbal Holland Rewards. Tagline: "Dutch heritage. African soil."
- Brand book at `/brand` and the design tokens in `src/app/globals.css` are binding for brand identity.
- Voice: warm, plain English, confident. Say "adults 18+". No stoner clichés, no medical claims. Marketing copy runs through `screenCopy`.
- Product imagery is `ProductArt`; no stock photos.
- Legal name and contact come from `legalNameOf` / `contactEmailOf` (`@/lib/contact`); Herbal Holland (Pty) Ltd takes online payments.

## Evidence on Hand

- Brand assets: `public/brand/` (posters, signage, social, video), `public/scenes/` (scene art), `public/merch/`, logo components in `src/components/brand/logo`.
- Documents: `docs/` (strategy, compliance, pricing, marketing plan, photography, press pitches, signage and accessories PDFs, system guide).
- Demo data: seeded network of 24 stores, ~18k members, 60 days of trading. This is demo data, not real traction; do not present it as customer numbers, testimonials or results.

## Product Principles

1. Compliance is structural: the right thing is the only path the UI offers.
2. Every surface earns its place for its own user; none is a lesser copy of another.
3. Built for 1,000 stores: fast and light at network scale, offline where the counter needs it.
4. One brand across shop, till, back office and TV; plain words over jargon.
5. Never fabricate proof: no invented customers, numbers or claims.

## Accessibility & Inclusion

Labelled inputs, visible focus, colour never the only signal, AA text contrast, and 44px touch targets on POS and mobile.
