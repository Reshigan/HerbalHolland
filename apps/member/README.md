# Herbal Holland phone app (iOS and Android)

A React Native (Expo) shell around the member web app at `shop.herbalholland.com`. The web app is the product: every
screen, price and rule lives there, and a web deploy reaches both phone apps at once. The shell adds what a browser tab
cannot: the opening animation, haptics, a bright screen for the card's QR, the Android back button, an
offline screen, and links out to Maps, WhatsApp and the phone.

One codebase, two builds (`HH_BUILD`):

| Build  | Where                                              | Shop                                              |
| ------ | -------------------------------------------------- | ------------------------------------------------- |
| `play` | Google Play (`com.herbalholland.app`)              | No. Rewards only: Play does not allow ordering.    |
| `full` | App Store, and the Android download from our site  | Yes. iOS is offered in South Africa only.          |

The Play build opens `/api/app?src=play`, which sets the `hh_play` cookie; the web app's proxy then keeps the shop out.

## How the web app knows it is inside the app

`src/lib/bridge.ts` injects a script before each page loads: it sets `<html data-native>` (the web app's `app:` styles
key on it, see `src/app/globals.css` in the web app) and answers `display-mode: standalone` media queries with yes.

## Run

```bash
cd apps/member
npm install
npx expo run:ios        # needs Xcode and CocoaPods
HH_BUILD=play npx expo run:android
```

`EXPO_PUBLIC_API=http://localhost:3000` points the app at a local web app.

## Notifications

The switch lives in the web app (Profile, "This phone"). It asks the shell for the phone's Expo push token, the shell
asks the system's permission, and the web app saves the token and sends through Expo's push service. A build needs
`EAS_PROJECT_ID` set (the Expo project that holds the Apple and Google push keys); without it the switch says the app
needs an update. A tapped notification opens the page it is about.

Do not run `next dev` from a checkout that has `apps/member/node_modules` installed: the web dev server watches it and
reloads the page in a loop. Install and run the app from a second checkout.
