// The Team app's own words: the first-run tour and the Help page read the same steps, so they never disagree.
export const TEAM_TOUR = [
  { title: "Your store on your phone", body: "Sign in with the same PIN you use on the till. The phone shows this store only, and it never sells or takes money: sales, payments, refunds and handovers stay on the till." },
  { title: "Today", body: "What needs doing now: online orders to pack, wholesale pre-orders and DC deliveries, an open stock take, and what changed this week (prices, new products, HQ news)." },
  { title: "Lookup and price check", body: "Search or scan a barcode to see the price a walk-in pays, the member price, any special, stock here and at stores nearby, and the product's facts." },
  { title: "Orders", body: "Start packing an order and mark it ready. The member collects it at the till, where their ID is checked and anything owed is paid." },
  { title: "Count", body: "When a stock take is open, count on the phone. Blind counts hide what the system expects, so count what is on the shelf." },
  { title: "Notifications", body: "Under Me, turn notifications on for this phone and choose which ones you want." },
] as const;

export const TEAM_HELP = [
  { q: "Sign in", a: ["Tap your name on the lock screen.", "Enter your 4-digit till PIN.", "Forgotten it? Your manager can set a new one in the back office."] },
  { q: "Pair a new phone", a: ["The manager opens Settings in the back office, types whose phone it is under Pair a staff phone, and taps Get phone code.", "Open the app on the phone and type the code. It works once, for 30 minutes.", "On an iPhone, add the app to the home screen first, then type the code in the app you opened from there.", "From then on, staff sign in with their PIN."] },
  { q: "Pack an online order", a: ["Open Orders.", "Tap Start packing on the order and pick the items.", "Tap Ready for collection when it is packed. The member gets a message.", "Hand it over at the till: the till checks the collection code and the member's ID (adults 18+), and takes payment if it is not paid."] },
  { q: "Wholesale pre-orders", a: ["They show under Orders with the shop's name.", "Under 100 g, pack it from this store's stock.", "100 g or more comes from the DC first. Once the manager receives the DC delivery in the back office, mark the order ready.", "The shop pays by card at the till when it collects, and the till checks the collector's ID."] },
  { q: "Check a price or stock", a: ["Open Lookup.", "Type a name, brand, SKU or code, or tap Scan and point the camera at the barcode.", "Tap a result to see the prices, any special, stock here and nearby, and the product's facts."] },
  { q: "The camera does not scan", a: ["Some phones can't read barcodes in the browser. Type the number under the barcode instead.", "Allow the camera when the phone asks. If you said no, allow it in the phone's settings for this app."] },
  { q: "Count a stock take", a: ["Open Count. It shows the stock take your manager started.", "Find the item by name, SKU or barcode, and type how many are on the shelf.", "Tap Save counts. Your manager approves the stock take in the back office."] },
  { q: "Notifications", a: ["Open Me and tap Turn on notifications. Allow them when the phone asks.", "Switch off the kinds you don't want.", "On an iPhone, add the app to your home screen first: notifications only work from there."] },
  { q: "Someone else wants to use the phone", a: ["Tap the lock at the top. The next person signs in with their own PIN.", "Notifications go to whoever turned them on, so turn them off under Me before handing a phone over for good."] },
  { q: "Unpair a phone", a: ["A manager signs in, opens Me and taps Unpair this phone.", "A lost phone can also be switched off in the back office under Settings, Devices."] },
] as const;
