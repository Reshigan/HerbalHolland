# Compliance by design

How the platform encodes South African rules. Background, dates and sources:
[research/COMPLIANCE-RESEARCH.md](research/COMPLIANCE-RESEARCH.md). **This is not legal advice.** Have counsel sign off
the settings below before launch and whenever the law moves.

## Legal position (as researched on 27 Sep 2026)

- Private adult use, possession and cultivation are decriminalised (*Prince*, 2018). The Cannabis for Private Purposes
  Act (2024) is **not yet in force**; draft regulations were published in February 2026; a Cannabis Bill for commercial
  trade is expected from mid-2027. On 18 Sep 2026 the Justice Minister confirmed the regulations still need Parliament.
- Commercial THC trade is therefore lawful only within **SAHPRA licensing**. Herbal Holland states it is
  SAHPRA-registered; the platform's default mode matches that: **MEDICAL**.
- Lawfully sellable today: Schedule 0 CBD within limits (complementary medicines, and foods with ≤ 0.0075% naturally
  occurring CBD), hemp products (non-consumables within the Schedule 6 exclusion for industrial hemp, ≤ 0.2% THC; 2% is the
  Plant Improvement Act's limit for growing hemp under permit, not for products; counsel to confirm), accessories, apparel, grow equipment (seeds: unclear, to be
  reviewed). Adjacent wellness lines without cannabis (collagen, plain protein) are sold as foodstuffs.

## The compliance engine

Pure rules in `src/lib/compliance.ts`, evaluated server-side for every POS sale and online order
(`src/server/compliance.ts → evaluateBasket`). The rules are **data** (`HQ → Compliance`, stored in `Setting`), so they
change without a deploy.

| Setting | Default | Effect |
|---|---|---|
| `thcMode` | `MEDICAL` | Licensed products need an active patient authorisation with monthly headroom and an authorised dispenser. `ADULT_USE` switches to verified adults with a daily limit. |
| `licensedOnly` | `THC` | Classes sellable only at stores whose `licences` include them (per-store, with `licenceRef` printed on invoices). |
| `minAge` / `ageRestricted` | 18 / THC, CBD, CBD_FOOD, CBD_TOPICAL, HEMP, ACCESSORY, GROW | ID check required (member verified, ID sighted, or SA ID number checked); under-18s blocked even if an ID was sighted. Supplements (no cannabis) aren't age-restricted by law, but every store is adults-only anyway. |
| `channels` | THC: POS + click & collect only | Class × channel matrix (POS, COLLECT, SAME_DAY, COURIER). |
| `noIncentives` | CBD | Classes that get no promotions, member or volume prices, markdowns, points, My Deals, welcome gifts or staff commission (Medicines Act s18A). CBD supplements are Schedule 0 complementary medicines, so they're listed until counsel clears them; licensed classes are always excluded in MEDICAL mode. HQ → Compliance → "No promotions, points or commission". |
| `dailyLimitGrams` | 30 | ADULT_USE daily cap per customer (posted sales + open orders). |
| `tobaccoBillMode` | off | When Bill B33-2022 commences: related products (pipes, papers, vapes) become in-store only (no click & collect or delivery). Points and promotions on them are unchanged: excluding them isn't built yet. |

## Rule-by-rule

| Obligation | Where it's enforced |
|---|---|
| SAHPRA medical pathway: authorisation on file, monthly quantity, authorised dispenser | `PatientAuth` register (no clinical condition stored), `User.canDispense`, `checkCompliance` (`needsPrescription`), dispensing register report |
| Schedule 6 register | Reports → Compliance → dispensing register (patient, authorisation, prescriber, batch, dispenser) |
| No advertising of medicines to the public | Storefront hides licensed products unless a signed-in patient has an active authorisation (MEDICAL mode); menu boards show a "Registered patient? Ask our dispenser." panel instead |
| Medicines Act s18A: no bonus/rebate/incentive schemes on medicines | `incentiveExcluded()` removes licensed lines (MEDICAL mode) and the `noIncentives` classes (CBD supplements by default) from promotions, member/volume prices, markdowns, points earn, My Deals, welcome gifts and drops (`quote`, `postSaleTx`, the till's offline price book); the till marks those lines "No deals or points · s18A" |
| Members only | `membersOnly` (HQ → Compliance, on by default): every sale needs a registered member, online and at the till (walk-ins join at the till in about 20 seconds). Offline, the till takes the member number from the member's card and the server resolves it on sync; an unknown number is audited as `compliance.offline_exception`. Membership is a control (verified adults, records, recall traceability). It doesn't make selling THC lawful: licensed products still need the SAHPRA pathway below |
| Non-members at the till | `guestSales` (HQ → Compliance, on by default, the exception to `membersOnly`): a customer who won't join gives a name, and a phone number if they like, before the sale is charged. Kept on the sale only (`Sale.guestName`, `guestPhone`): no member record, points, member prices or marketing. The age check, the licence gate, the patient rule (MEDICAL) and members-only drops still apply; in ADULT_USE the daily limit counts what the same phone number bought that day, and only the basket when no number is given. Recall notices go to the numbers given; erasing a member blanks the sales their number was left on. Online stays members only. **Counsel to confirm** before relying on membership as a control: it no longer covers every sale |
| Member QR at the till | `memberQrAtTill` (HQ → Compliance, on by default, needs `membersOnly`): a till sale needs the member's Rewards QR read by the camera or a scanner, not a typed number or a name search. The server refuses an unscanned sale when online; offline, the till applies the same rule. A new sign-up at the till counts as verified. If the member can't show the QR, a manager approves the sale, recorded as `pos.member_qr_override` in the audit log. Limit: the QR doesn't change, so a screenshot passes; staff still check the ID where the age rule asks for it. |
| Membership terms (CPA s22 plain language, s49 notice of key terms; ECTA s43 supplier information, s44 cooling-off; POPIA) | `/legal/terms`, versioned (`TERMS_VERSION` in `src/lib/terms.ts`). The key terms are shown before acceptance on every sign-up (online join, the till's new-member sheet and the back-office enrolment), and joining is refused without acceptance. The accepted version and time are stored on the member (`Customer.termsVersion`, `termsAcceptedAt`) and in the audit log. Counsel signs off before launch; the directors' names (ECTA s43(1)(f)), address and phone come from the franchisor company record (HQ → Stores → the distribution centre → Owner), and the review notes disappear once HQ → Compliance records counsel's sign-off |
| Returns, refunds and delivery (CPA s56 faulty goods; ECTA s42 exclusions, s43 delivery terms, s44 cooling-off, s46 30-day delivery) | `/legal/returns` and `/legal/delivery`, linked from the storefront footer and in the sitemap; the copy is in `src/lib/policies.ts` and passes `screenCopy()` in a unit test. Faulty goods: repair, replacement or refund within 6 months, the return at our cost. Online orders: cancel within 7 days after delivery, the member pays only the direct cost of returning, refunded within 30 days to the original payment method. The ECTA s42 exclusions (made-to-order merch; opened food, drink, supplements and skin care) are marked "For counsel" on the page. Delivery by courier from the warehouse, only to the member named on the order (18+, ID on request); licensed medicines never delivered; tracking by SMS; fees, the free-delivery threshold and the same-day cut-off read from HQ → Online orders. Counsel reviews both before launch |
| Returns in practice: CPA s56 (faulty, unsafe or unfit goods: repair, replace or refund within 6 months, at the supplier's cost) | `src/lib/returns.ts` `returnEligibility()`: reasons *faulty*, *damaged* and *wrong item* (and *other*) may be requested until the end of the day 6 calendar months after delivery or collection (`RETURN_WINDOWS.defectMonths`), on any class including made-to-order merch; the collection is at our cost; the refund (`refundBreakdown()`) is each unit's share of what was paid plus the delivery fee once the whole order has come back. Requests outside the window are refused with the date it closed. Staff decline with a reason the member reads (audited `return.decline`). Tests: `tests/returns.test.ts`, `tests/integration/returns.test.ts` |
| Returns in practice: ECTA s44 cooling-off (cancel an electronic transaction within 7 days of receiving the goods; the consumer bears only the direct cost of returning them; refund within 30 days) and s42(2) exclusions | Reason *changed my mind*: until the end of the 7th day after delivery (`RETURN_WINDOWS.coolingOffDays`), refused for made-to-order merch (s42(2)(f), counsel to confirm) and licensed medicines; consumables and skin care (`SEALED_CLASSES`: CBD, CBD_FOOD, CBD_TOPICAL, SUPPLEMENT) only unopened and sealed, which the member confirms on the form and staff check on receipt (s42(2)(c), counsel to confirm). The delivery fee isn't refunded on a change-of-mind return of the whole order: it covers the courier that collects the parcel, the direct cost of the return (s44(3)). **Counsel to confirm** this treatment against s44(2) ("refund all payments") before launch. Refunds go back to the original payment method (Peach/Yoco refund by amount; pay-in-store by hand) as soon as the parcel is received, well inside the 30 days |
| Member support (CPA s22 plain language; POPIA s11, s14, s18) | `/support` and HQ → Support (`src/lib/support.ts`, `src/server/support.ts`): plain-English form; a visitor consents to the use of their details to reply (ticked, not pre-ticked); only the name, email, phone and what they wrote are kept; guests' IPs only as a keyed hash to limit repeats; the audit log holds numbers and categories, never the message; resolved tickets and their messages are deleted a year after they close (daily job, `support.purge`); photos are served only to the member and the staff who may see the ticket. Service levels (first reply within 1 business day, resolved within 5, SAST business days) are shown on every ticket |
| Reviews with photos (Medicines Act: General Regulations reg 42, no advertising of scheduled medicines to the public, and s20, nothing false or misleading; ARB Code; POPIA) | Verified purchases only (a posted sale line), never on licensed products; the copy is screened (`screenCopy`) before it's posted; up to three JPG/PNG photos checked by their bytes (5 MB each) and served through the app; HQ → Reviews hides a review with a reason (audited `review.hide`); a hidden review is never shown, never counted in the rating and never in the Product structured data (`productReviews` and `ratingsFor` read `hidden`; `src/lib/seo.ts` is unchanged) |
| 18+ | Age gate online; ID checks at the till and at every handover/delivery (`Order.idChecked`); `AgeCheck` recorded per sale |
| Regulatory classes | Each product has one: `THC` (licensed), `CBD` (CBD supplements: oils, softgels), `CBD_FOOD` (coffee, tea, protein), `CBD_TOPICAL` (creams, balms), `HEMP`, `SUPPLEMENT` (collagen, plain protein; no cannabis), `ACCESSORY`, `APPAREL`, `GROW`. `validateProduct()` holds each class's rules; HQ's product form checks them live and the save action again, and changes are audited as `compliance.product`. The catalogue import (HQ → Catalogue → Import) runs the same checks (`validateProduct()` and `screenCopy()`) on every row of the spreadsheet before anything is written, never creates a category, and is audited once per file as `catalogue.import` with its counts |
| Schedule 0 CBD supplements (GN 586 of 2020): ≤ 600 mg per pack, ≤ 20 mg/day, low-risk claims, ≤ 0.001% THC in consumables | `validateProduct()` (class `CBD`) on the product master, plus ingredients and an allergen declaration; approved claims only on product pages; no incentives by default (`noIncentives`, above) |
| CBD food & drink (GN 586 of 2020, processed ingestible products): ≤ 0.0075% CBD, only the cannabinoids naturally in the source material, ≤ 0.001% THC | `validateProduct()` (class `CBD_FOOD`): net content required; CBD per pack ≤ net content × 0.075 mg (0.0075%; a millilitre counts as a gram), e.g. at most 18.75 mg in 250 g; the "only the CBD naturally in its ingredients" tick (no isolate or distillate added); THC max ≤ 0.001%; ingredients and allergens. Promotions and points allowed |
| CBD skin care: ≤ 0.001% THC, applied not taken | `validateProduct()` (class `CBD_TOPICAL`): THC max ≤ 0.001%, no daily dose, net content and ingredients, claims screened. Legal basis defaults to the cosmetics route (Act 54 of 1972); counsel to confirm. Promotions and points allowed |
| Supplements without cannabis (collagen, plain protein) | `validateProduct()` (class `SUPPLEMENT`): no CBD fields, and ingredients naming CBD, cannabis or hemp are refused; net content, ingredients and allergens required. Sold as foodstuffs (no health claims); promotions and points allowed |
| Allergens and product facts (Foodstuffs, Cosmetics and Disinfectants Act, labelling regulations R146 of 2010) | Food, supplements and CBD supplements declare the R146 major allergens (cereals containing gluten, crustaceans, molluscs, eggs, fish, milk, peanuts, soybeans, tree nuts) or "No major allergens", which must stand alone (`ALLERGENS`); with net content and ingredients (`PRODUCT_FACTS`). Required before listing; members see them under "Product facts" on the product page, and the till shows net content and "Contains: …" on the basket line with the ingredients one tap away (offline too) |
| Advertising (ARB Code; Medicines Act s20 and General Regulations reg 42; R146 for foodstuffs) | `screenCopy()` lints campaign copy, product copy and claims, category names and blurbs, events, drops and reviews (medical claims, conditions, intoxication, minors, absolute claims, and food and supplement health claims: boost, detox, fat-burning, anti-ageing, immunity, weight loss, slimming, metabolism) and blocks sends |
| POPIA s69: consent / soft opt-in, opt-out in every message | Per-channel consent flags + `ConsentEvent` ledger; campaigns send only to consenting members; sender footer on every message: "Reply STOP" on texts, a signed one-click unsubscribe link on emails (`/unsubscribe`) |
| POPIA s69: consent when joining in store | Till and back office can't create a member until staff ask the scripted deals question (`DEALS_QUESTION`) and record yes or no; the ledger stores the exact question asked, and email is only opted in when an email address was given. Interests (CBD, accessories, merch, grow, events; never licensed medicines) are optional, self-declared and power the "Into …" campaign audiences |
| CPA Reg 4 contact windows (no Sundays/public holidays; Sat 09–13; weekdays 08–20) | `marketingWindow()` with the SA public-holiday calendar; out-of-window sends are auto-scheduled (`nextMarketingSlot`); drop alerts wait for the next allowed slot |
| Social media (Meta, TikTok and X rules on drugs; Medicines Act General Regulations reg 42) | HQ → Campaigns → Social: `screenSocial()` blocks THC, cannabis or CBD alongside buying, price, delivery or discount wording, and every `screenCopy` rule; pictures are brand artwork only; organic posts only (Meta rejects cannabis and CBD ads); no TikTok |
| Merch (held in stock) | Sold as a standalone product, never given away with or earned by medicine purchases (s18A); designs carry the brand and heritage motifs only (no cannabis leaves, slogans or claims); merch has the CPA s56 and change-of-mind rights like anything else. A variant made to order (one with a merch partner code) is excluded from change-of-mind returns (ECTA s42; counsel to confirm) |
| Launch programme (drops, welcome gifts, My Deals, events, quests) | Drops refuse medicine variants (licensed, and the `noIncentives` classes); gifts and My Deals run through the pricing engine, which excludes medicines from every incentive; events are 18+ with ID at the door; quest points are earned for learning, never for buying medicines |
| POPIA: objection to profiling (s11(3)) | My Deals use purchase history only for members with `personalisedOffers` on; the Rewards app lets members turn it off, and push only reaches members who subscribed (consentPush) |
| CPA 2026 opt-out registry (monthly cleansing) | `Suppression` table (NCC registry imports + refusals) checked on every send |
| POPIA minimisation, special personal information | SA ID stored as HMAC + last 4; no diagnoses; access scoped by role. HQ's member export (s23) covers every table that holds the member, and erasure (s24, `src/server/popia.ts`) deletes or blanks all of it, uploaded photos included, keeping only what the law needs (sales and tax invoices, the points ledger, dispensing records, refunds, the do-not-contact list). Message texts are blanked after 12 months (the row stays). Sign-in codes (they hold a phone number or email) are deleted a day after they're issued and expired sessions daily; client IPs are kept only as keyed hashes in rate-limit rows, deleted after two days. "Already linked to another member" answers (which can reveal membership, and so patient status) stop after three a day per person |
| Medicines Act s18A: staff commission | Commission (`src/lib/commission.ts`) never applies to the classes `incentiveExcluded()` returns (licensed medicines in medical mode, and `noIncentives`: CBD supplements by default), whatever rate HQ sets; HQ → Commission shows them locked at 0% with the reason |
| BCEA: commission is remuneration | The franchisee (employer) switches commission on per store and agrees it with staff in writing; the platform calculates and freezes each month for payroll (CSV) and never deducts: refunds reduce a month's commission, never below zero |
| POPIA: monitoring staff (loss prevention) | Transparent rules only (`src/lib/loss.ts`), each alert showing its evidence; an alert is never shown to or emailed to the person it's about; owners, area managers and HQ see their scope. Franchisees must tell staff in their employee privacy notice that till, cash and stock activity is monitored for loss prevention |
| POPIA s72: banking slips stored abroad | Slips (the business's bank details, a staff name or signature) go to Cloudflare R2 in the EU jurisdiction (no South African location): record the transfer in the POPIA register, or keep them on our own server (`UPLOAD_DIR`). Served only through the app to the store's managers, owner and HQ, every view audited |
| SARS tax invoices | Every sale emailed as an abridged tax invoice (≤ R5,000) or full tax invoice (buyer name/address/VAT captured above R5,000); serials per device; non-VAT-vendor franchisees issue plain invoices with no VAT |
| Competition Act s5(2): no minimum resale price maintenance | RRP is a recommendation; franchisees set shelf prices, and HQ can see them but can't change them (the store pricing and stock actions refuse HQ roles); margin guardrails warn but never block |
| CPA franchise rules: marketing fund in a separate account | Levy tracked separately on statements and in HQ finance (levy collected vs campaign spend) |
| Product safety & recalls | Batch status (quarantine/recall) blocks sale instantly network-wide; trace to stores and customers; announcement with acknowledgement; customer notification |
| Cannabis waste destruction | Adjustment reason `DESTROYED` with witness, in the movement ledger |
| Audit | `AuditLog` for sales exceptions, price overrides, stock takes, recalls, settings, campaigns, logins |
| herbalholland.com (brand site): advertising | Brand, standards, categories, stores, franchise, press and careers, every page leading to the shop: no prices, deals or health claims on the site yet; licensed medicines appear only as a pharmacist service for registered patients (General Regulations reg 42: scheduled medicines aren't advertised to the public); 18+ gate as on the shop; every string in `sites/herbalholland.com/content.ts` passes `screenCopy()` in a unit test; a Privacy Policy (POPIA) at `/privacy` and Terms of Use at `/terms`. Enquiries are kept in Cloudflare D1 under its EU jurisdiction (POPIA s72: record it in the register) and deleted by the Worker's daily job a year after they arrive, or 30 days after HQ has them. The early-access list (until the shop opens): an email or mobile number, optional first name and province, an "I'm 18 or older" tick and an unticked-by-default consent to hear about the launch (POPIA s11(1)(a) and s69 opt-in for electronic direct marketing; the consent wording's version is kept with each sign-up), stored in the same EU D1 and deleted after 12 months at most; every launch message carries an opt-out (CPA s11, POPIA s69) |
| CPA franchise regulations: disclosure and fair marketing | Franchising isn't marketed: herbalholland.com has no franchise page or enquiry form. For enquiries already received, the disclosure document goes out at least 14 days before signing: HQ records the date, and a lead can't be marked signed sooner (`src/lib/leads.ts`). Counsel reviews the franchise copy and the disclosure document |
| POPIA: sales reps' visits | A rep records a shop's contact person, phone and email, and the phone's location when checking in and out (staff are told in the rep app's help that visits are located). A year after the visit, the contact details of a shop that never became a customer and all location points are blanked by the daily job (`trade.visitDetails`); the visit's shop name, day and outcome stay. A rep's sale from own stock needs the ID tick (18+) and records it on the sale. |
| POPIA: franchise enquiries | Consent to reply ticked on the form; only HQ admin and HQ team see leads; IPs are kept only as a keyed hash to limit repeat submissions; not-a-fit leads are deleted a year after their last change (daily job); HQ admin can delete a lead on request (audited) |

## Trade (wholesale)

The trade channel sells to businesses (pharmacies, independent retailers, cafés, wellness practices, wholesalers),
never to the franchise stores and never licensed medicines. `evaluateTradeBasket()` (`src/lib/compliance.ts`) is the
only basket rule it uses; `src/lib/trade.ts` holds the pricing, case, credit and ledger rules, and
`src/lib/trade-licences.ts` the licences a buyer must hold.

| Obligation | Where it's enforced |
|---|---|
| Medicines Act s22A: who may be supplied | Schedule 0 CBD and the excluded products (CBD food and drink, skin care, hemp, supplements, accessories, apparel, grow) may be sold to any business. THC is never traded: `tradeAllowed()` says no whatever the account or the seller holds, `tradeQuote` prices it at nothing and the basket rule names the line. Each account carries the classes HQ approved it for (`TradeAccount.classes`, never THC); the selling store must hold a licence for any class in `licensedOnly` |
| Medicines Act s18A: incentives | A consumer rule: trade quantity breaks and TRADE list prices are prices, not bonuses, and apply to every class. Promotions reach a trade basket only when HQ adds the WHOLESALE channel to them, and even then medicines (`incentiveExcluded`) get none. No points, member prices, My Deals or gift vouchers on trade |
| VAT Act s20: full tax invoices | Every WHOLESALE sale is a full tax invoice (a credit note for a refund): the seller's legal name, address and VAT number, and the buyer's legal name, address and VAT number from the account (`Sale.buyer`), numbered `TI-…` for orders or by the till for counter sales; unit prices ex VAT, VAT worked out per line (15%, rounded half up to the cent), the total incl. VAT. A non-vendor franchisee's till issues an "Invoice" without VAT, as SARS requires |
| CPA: juristic customers | The Act largely doesn't apply to juristic persons above its asset/turnover threshold, but the trade terms (`trade.termsVersion`, accepted on application and stored on the account) are still plain and fair: prices ex VAT with VAT shown, the minimum order and case packs before ordering, delivery and handling fees from settings, EFT orders held three days, invoices due after the agreed days, credit limits applied the same way every time (`creditDecision()`), short shipments invoiced only for what went, a refund by hand named on a cancelled paid order |
| Licences the buyer holds (business policy; counsel to confirm) | `requiredLicences(kind, classes)` decides what an account must hold for its kind of business and the ranges it buys. **Pharmacy:** the licence to own the pharmacy (Pharmacy Act 53 of 1974 s22, Department of Health) and its SAPC recording. **Health practice:** its practice number (BHF PCNS, with HPCSA/AHPCSA registration; lapses yearly). **Café:** a business licence (Businesses Act 71 of 1991, meals and perishable food; the municipality) and a certificate of acceptability for the premises (R638 of 2018). **Retailer or online shop:** a company gives its registration certificate (Companies Act 71 of 2008, CIPC; the account's registration number), a sole proprietor (no registration number) its SARS tax registration (Tax Administration Act 28 of 2011 s22: the income tax reference number and the notice of registration). **Distributor, other:** must be companies, and give the CIPC certificate. **Distributor buying CBD supplements:** a SAHPRA licence to wholesale or distribute (Medicines Act s22C(1)(b)). **Anyone buying CBD food and drink:** the certificate of acceptability. Mandatory at `/trade/apply` (number, expiry where it lapses, and the document: PDF/JPG/PNG ≤ 5 MB, its type told by its bytes, nothing stored until every document passes). HQ compares each document with the issuer's register and verifies or rejects it (the reason is emailed), audited (`trade.licence.submit` / `.verify` / `.reject`). `licenceStanding()` is "verified and in date"; approval, a change of kind, ranges or registration number (company or sole proprietor) on an approved account, portal and HQ orders, shipping or handing over an order, and till trade sales all refuse while a required licence is missing, waiting, rejected or lapsed (a renewal waiting for HQ doesn't interrupt a licence still in date). The daily job (`tradeLicenceExpiry`) reminds 30 days before a licence lapses and puts an approved account whose licence has lapsed ON_HOLD (reason "licence"); verifying the renewal lifts it. Documents are served only through the app (`/trade/licences/[id]/file`) to HQ and the account's own buyers, every view audited (`trade.licence.file_view`) |
| 18+ | Applicants attest that everyone who orders for the business is 18 or older (`adultAttestedAt`); the collector's ID is checked at a click & collect handover (`idChecked`), and the sale records `ID_SIGHTED` |
| POPIA | Buyers are business contacts: a name, work email and optional phone; sign-in codes are emailed and logged without the code; the application notice to the trade team carries the business, not the contact details; closing an account ends every buyer's session. Licence documents can carry personal information (a sole practitioner's registration, a sole proprietor's tax number): they are private objects in storage, never linked publicly, shown only to HQ and the account's buyers; the application form's IP is kept only as a keyed hash to limit repeat applications (five an hour) |

## Operating procedures the software assumes

1. Legal review of MEDICAL-mode flows, the claims library and the class × channel matrix.
2. Each store's licences/permits captured in HQ before it sells licensed products.
3. Dispensers designated per store (`canDispense`) and trained.
4. Patient authorisation documents stored in document storage (`documentRef`), verified by a dispenser.
5. Direct-marketing registration with the NCC; monthly registry import into Suppression.
6. Information Officer (Reshigan Govender) registered with the Information Regulator; privacy notice published; PAIA manual for Herbal Holland (Pty) Ltd, which owns the online business, published at herbalholland.com/paia (`sites/herbalholland.com/content.ts` → `PAIA`; linked from the storefront footer and Rewards settings; review it yearly).
7. Before switching to `ADULT_USE`: confirm the commencement notice, limits and channel rules, then update settings per
   region/store.
8. Counsel to confirm before the wellness range launches: whether Schedule 0 CBD supplements may carry incentives
   (until then they stay in `noIncentives`); the legal basis for CBD skin care; that collagen and protein powders are
   foodstuffs rather than health supplements (complementary medicines; if so, add `SUPPLEMENT` to `noIncentives`);
   and the CBD food products' labels (net content, ingredients, allergens, the naturally-occurring statement).

## Books and records (accounting)

Each company's books are kept in the platform (`/books`) and meet what the record-keeping laws ask of them:

- **Kept for at least seven years and complete** (Companies Act 71 of 2008 s24, which asks for seven years, and s28;
  Tax Administration Act 28 of 2011 s29–s30, which asks for five years from the return).
  Journals are never deleted or edited once posted: a mistake is reversed, and an automatic journal is corrected
  by correcting its source (the sale, invoice or deposit), which posts the difference. Drafts can be deleted until
  approved.
- **Traceable.** Every automatic journal names its source document. Every manual journal records who drafted and who
  approved it. Closing and reopening a month, VAT-period closes, imports and exports are all audit-logged.
- **VAT** (Value-Added Tax Act 89 of 1991):
  - Output and input VAT come from the tax invoices themselves, never recomputed.
  - Non-vendors (below the registration threshold) charge none, and the VAT they pay is part of their cost.
  - The VAT201 working is produced per the company's SARS category (A, B or C). Filing stays with the vendor or
    their accountant on eFiling.
- **Retention after a company leaves the network:** its books stay readable for seven years after its last
  transaction. Removing a company never removes its journals, and nothing purges them.

## Gift vouchers (CPA s63) and reorder reminders

**Gift vouchers are money, not an incentive.** A prepaid voucher is consideration the member already paid; it carries
no bonus value on purchase, earns nothing on top, and is never discounted. So it pays for anything in the range,
licensed medicines included. That is a matter of law: Medicines Act s18A forbids inducements, and a voucher offers none.
It is redeemed online at checkout or at the till as a tender like any other, medicines included: the till checks the
voucher on the server and redeems it as the sale posts (never on a sale queued offline).
**Validity: three years** from the date of issue (Consumer Protection Act s63(2)), enforced by `expiresAt` (set when
the voucher is issued, not when it is bought), refused at checkout after that, and marked EXPIRED by the daily job.
Unspent balances stay on the voucher until then (s63(3)); the liability report is the sum of active balances.
**No cash-out.** A voucher can't be exchanged for cash, and a refund never turns one into cash either: what a voucher
paid on a sale goes back onto that voucher first (`allocateRefund`), at the till and for online returns alike, and only
what was paid in money is refunded in money. VAT: none at issue; accounted for on the sale it pays for (VAT Act
s10(18) treatment of vouchers), which is what the posted sale records, at the till or at handover.
The one exception is a member's referral credit (the affiliate wallet): its owner can take it as cash at any till,
from the HQ minimum (`loyalty.affiliateCashMinCents`, R50 by default) up to R2,000 at a time, paid by a till manager
from the drawer, audited (`referral.cash_payout`) and posted as HQ settling the liability (`referral-payout`).

**Reorder reminders are transactional, not marketing.** A reminder exists only because the member set it, on the
channel they chose, for one product, with an interval they picked, and they can stop it in one tap. It is a service
message about that request, so it is sent regardless of the marketing consents (POPIA s69 governs unsolicited
direct marketing; CPA Reg 4's contact hours apply to direct marketing). The content, though, is confined to the reminder
and the one-tap link, with no offers, no promotions and no other products, so it never becomes marketing by the back
door. Every send is logged (`MessageLog`, kind TRANSACTIONAL), and setting or stopping a reminder is audited
(`reminder.set`, `reminder.cancel`). No charge is ever taken: there is no stored card until Peach Payments approves
tokenisation, and a reminder never places an order. The member does, from their bag.

**Wishlists and saved addresses** hold personal information (what a member wants; where they live) and are shown
only to that member; the address goes to the fulfilling store on the order itself, as before. Both are deleted when
HQ erases the member.

## Club plans (subscriptions)

**Members only, adults 18+.** A club plan (for example 3 pre-rolls or 3 g a week, paid monthly upfront) is open only to a signed-in,
age-verified member, and the allowance is collected or delivered like any other order, so every check that applies to
an order applies to the claim: the compliance engine evaluates the basket, the store hands it over against the member,
and stock moves through the normal pick. HQ builds and prices plans at HQ → Club plans; a plan stays a draft until HQ
switches it on, and only active plans are shown.

**What a plan may hold.** A plan may only list products of classes that are not licence-gated and carry no
no-incentive rule (by default that excludes THC and CBD supplements). A subscription price is a standing discount on a
recurring purchase, which Medicines Act s18A forbids on medicines, so the HQ form refuses those products and the
claim checks again. Plan copy goes through `screenCopy`: no medical claims and no stoner clichés.

**How it is paid.** There is no stored card until Peach Payments approves tokenisation, so nothing is ever charged
automatically. Members pay monthly upfront. Each month is its own online order at the plan's
monthly price; the first is raised when the member joins and the month starts the day it is paid, and each month after
runs to the same calendar date (days 29 to 31 fall back to the last day of a shorter month). The daily job
(`subscriptions` step) raises the next month's order a few days before the current month ends and sends it as a payment
link by SMS; the member pays it at `/checkout/pay`. A paid month holds four weekly allowances, each claimed once (one
unclaimed week may carry into the next if the plan allows). A month's allowance opens only once it is paid. If it isn't
paid within the grace days (HQ → Settings, default 3), the order is cancelled with nothing charged and the plan shows as
overdue with no allowance until the member keeps the plan and pays a new month; an unpaid first month cancels the plan.

**Cancelling (CPA s14).** A member can cancel at any time from `/club/subscriptions`. The cancel takes effect at the
end of the month already paid for (the member keeps that month's weekly allowances), or at once if the current month is
unpaid. Nothing renews after a cancel, and a paid month is not partly refunded except where the law requires it. Until
the month ends the member can keep the plan instead. There is no pause. The price is fixed at the price the member joined at. The terms
are published at `/legal/subscriptions` and versioned with the other policies; accepting them is a condition of joining.
For counsel: whether a paid but unclaimed period may simply lapse (the plan may roll it over once; CPA s48 fairness),
the notice we give before changing a plan, and whether CPA s14's 20 business days' notice and cancellation rules apply
to a plan billed month by month, and whether keeping a paid month without a partial refund is fair.

**Records.** Every join, keep (resume), cancel, store change and HQ plan change is audited (`subscription.*`).
The billing orders post as online sales through the ledger like any other; each weekly claim is an order already
paid (`paymentRef SUB:<claim>`) and posts no second sale. Subscriptions, their months and weekly claims are in the member export and
are deleted when HQ erases a member; the orders stay with the sales records.
