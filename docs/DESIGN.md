# Herbal Holland design system

One calm, branded experience across every Herbal Holland surface: the POS till, the store back office, the HQ console and the member apps (shop, Rewards, staff). Holland orange on warm black, cream for working surfaces, gold only for Founding members.

## Principles

1. **One job per screen.** Every screen has one primary action, filled in `accent`. Everything else is a quiet secondary pill or a text link.
2. **Bots do the hard part.** Replenishment, approvals, reminders and reports run in the background. Screens show the result and one button to accept it, not the workings.
3. **Big, warm, plain.** Large type, large touch targets (`touch`, 56px+ on the till), short sentence-case words.
4. **Same parts everywhere.** The till, the back office and the apps use the same buttons, cards, badges and type. Only the ground changes: dark on till and apps, cream content with a dark sidebar in the back office.

## Content fundamentals

- Warm, plain English, confident. "Pay R180", not "Proceed to payment".
- Sentence case everywhere, including eyebrows and buttons. No ALL CAPS except the FOUNDING MEMBER foil line.
- Adults 18+. No stoner clichés, no medical claims.
- Numbers are the hero on the till: totals in Display `total`, tabular figures.
- Errors say what happened and what to do next, in one line.

## Visual foundations

- **Colour.** `surface` is the ground (ink-950 dark, ink-50 cream light). `surface-raised` for cards, `surface-sunken` for inputs. `accent` (brand-500) fills the one call to action; on light, orange text uses `accent-text` (brand-700) to keep 4.5:1. `text-muted` is never fainter than ink-450 on dark or ink-500 on light. Never hard-code other brand colours.
- **Gold.** `gold-200/400/600/800` only, and only for the Founding member card and the Gold tier. No gradient text.
- **Type.** Outfit (`display`) for headings, totals and the wordmark. Inter (`sans`) for UI. Tabular numbers for money and quantities.
- **Shape.** Cards and product tiles `radius-2xl`, sheets and member cards `radius-3xl`, inputs `radius-xl`, every button and chip `radius-pill`.
- **Space.** 4px base: `space-1` to `space-8`. Till grid gap `space-3`, card padding `space-4`, sections `space-6`.
- **Depth.** Flat. Edges with `border`, no heavy shadows, no glows.
- **Charts.** `series-1..8` in fixed order, one axis, legend only for two or more series, text in ink.
- **Motion.** 150–200ms ease-out for presses and sheets. Respect reduced motion: no motion at all.

## Iconography

lucide icons at 16–20px (24px on the till), stroke 1.9, in `text` or `text-muted`. An icon never carries meaning alone: pair it with a word.

## Surfaces

| Surface | Ground | Notes |
|---|---|---|
| POS till (10-inch tablet) | Dark | Category rail, product grid, one cart, one Pay button. Day start and day end live in the menu. |
| Store back office | Cream content, dark sidebar | Today, Sell, Stock, Money, People, More. A to-do inbox fed by bots on Today. |
| HQ console | Cream content, dark sidebar | Network, Products, Stock, Members, Money, More. |
| Member apps | Dark | Five tabs: Shop, Deals, My card, Orders, Stores. |

## Usage rules

- One `accent` fill per screen.
- Colour is never the only signal: pair status colours (`success`, `danger`) with a word or icon.
- Touch targets at least `touch` (44px); till buttons 56px or more.
- No gradients, no emoji, no left-border accent cards, no blue-purple anything.
- Founding members get the black and gold card with FOUNDING MEMBER in `founding`. Nobody else uses gold.

## Devices and layouts

| Device | Who | Layout |
|---|---|---|
| 10-inch tablet, landscape (till) | Till staff | Three columns: category rail 96px, product grid 3–4 columns of 160px+ tiles, cart 360px fixed right with the Pay button pinned to its foot. Nothing scrolls but the grid. |
| 10-inch tablet, portrait (till) | Till staff | Category chips across the top, grid 3 columns, cart as a bottom sheet with the total and Pay always visible. |
| Phone (member apps, staff app) | Members, staff on the floor | One column, bottom tab bar of five, thumb-reach primary action at the bottom. Cards full width, `space-4` margins. |
| Laptop / desktop (back office, HQ) | Managers, HQ | Dark sidebar 248px with six groups, cream content max 1280px, tables with sticky first column. Today page: inbox left, numbers right. |
| Tablet in the back office | Managers on the floor | Sidebar collapses to icons; tables become cards below 900px. |
| TV 16:9 (menu board) | Customers | Dark, 3–4 large columns, no interaction. |

Breakpoints: phone < 640px, tablet 640–1279px, desktop ≥ 1280px. Design the till at 1280×800 and 800×1280 first.
