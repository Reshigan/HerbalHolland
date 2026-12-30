// The rep app's own words: the first-run tour and the Help page read the same steps, so they never disagree.
export const REP_TOUR = [
  { title: "Your day", body: "Today lists the shops you plan to visit. Add a visit for a customer of yours, or for a new shop you walk into." },
  { title: "Check in at the shop", body: "Tap Check in when you arrive and Check out when you leave. The app saves the time and where the phone is, only at those two taps. Allow location when the phone asks." },
  { title: "What the shop needs", body: "Write down who you saw, how interested they are and what they need. Then find products and enter quantities at trade prices, ex VAT." },
  { title: "Order or sell", body: "Place an order for delivery or pickup at one of our stores. If you carry stock, you can hand the goods over and the tax invoice goes to the shop at once." },
  { title: "Sales and incentive", body: "Today shows your sales against your targets. The incentive counts invoices that are paid, less anything credited back." },
  { title: "When something goes wrong", body: "Goods returned, damaged or lost on the way: open the invoice under Orders and report it. HQ checks and credits the shop." },
] as const;

export const REP_HELP = [
  { q: "Add a visit", a: ["Open Today and tap Add a visit.", "Choose one of your customers, or type the details of a new shop.", "The visit appears on Today for the day you chose."] },
  { q: "Check in and check out", a: ["Open the visit and tap Check in here when you are at the shop.", "The phone asks for its location. Allow it.", "If the phone finds no location, you can go on without one. HQ then sees the visit as no location.", "Tap Check out when you leave."] },
  { q: "The phone does not ask for my location", a: ["Open the phone's Settings, then Apps, then HH Wholesale, then Permissions.", "Set Location to Allow only while using the app.", "Switch the phone's location on, and step outside if you are deep indoors."] },
  { q: "Take an order", a: ["Check in first.", "Search for a product and enter the quantity. Quantities go in whole cases.", "Prices show ex VAT, with the price including VAT next to it. The total shows VAT on its own line.", "You may take a little off the order yourself, up to the limit shown. Enter it under the quantities.", "Tap Save quantities. Stock in our stores then shows which stores have the order in stock for a pickup.", "Choose how the shop pays: EFT, on account, or by card at the store when it picks up.", "Choose delivery or pickup at a store. A pickup shows on that store's till as a wholesale collection.", "Tap Place the order. For EFT, the shop gets a pro forma invoice by email."] },
  { q: "See the wholesale prices", a: ["Open Prices. It lists every product you can sell, with the wholesale price ex VAT and including VAT.", "Search by name, or choose another of your stores to see its stock.", "The prices are the ones an order uses. A shop with its own agreed prices sees those on its visit instead."] },
  { q: "Sell from my own stock", a: ["This shows only if HQ gave you stock of your own.", "Enter the quantities, then choose how the shop pays under Or hand the goods over now.", "Tap Sell now from my stock. The tax invoice is emailed to the shop and opens on your phone.", "Hand cash in to HQ. Today shows how much you hold."] },
  { q: "The shop has no trade account", a: ["Save the visit with the shop's details and the quantities it wants.", "Tap Open the application on the visit and fill it in with the owner.", "HQ approves the account and gives it to you. Then you can order for it."] },
  { q: "Find an invoice", a: ["Open Orders and tap the order or sale.", "Tap Tax invoice to open it. You can share it from there.", "An order gets its tax invoice when it ships or is picked up."] },
  { q: "Returns, damages and goods lost in transit", a: ["Open the invoice under Orders and tap Report a return, damage or loss.", "Choose what happened, enter the quantity for each item and say what you saw.", "HQ approves or declines. You see the decision on the invoice."] },
  { q: "How my incentive is worked out", a: ["Sales against targets count the orders you took and what you sold, ex VAT, without cancelled orders.", "Commission and bonus count tax invoices from this month that are paid, less credits.", "An invoice paid later adds to the month it was invoiced in. HQ confirms what is paid out."] },
  { q: "No signal", a: ["The app needs a connection to save.", "Write the details down, and enter them when you have signal again."] },
] as const;
