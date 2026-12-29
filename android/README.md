# The till on Android (APK)

`android/till` packages the till (`/pos`) as an Android app: a Trusted Web Activity, so it is Chrome running the web
app full screen, without an address bar. Nothing of the till lives here; updating the web app updates every till.

- **Install on a till tablet:** download `https://shop.herbalholland.com/apps/hh-till.apk` on the tablet, allow
  "Install unknown apps" for the browser once, open the file. The app opens `https://shop.herbalholland.com/pos`.
  Chrome must be installed and up to date (it runs the till); without it the app falls back to a basic web view.
- **No address bar:** Android checks `https://shop.herbalholland.com/.well-known/assetlinks.json` (in `public/`) for
  this app's signing-key fingerprint. Until the site is live there, the app shows a slim address bar; it still works.
- **Signing key:** `herbal-holland-till.jks` (alias `till`) and its password are kept by HQ, never in the repository.
  Every update must be signed with the same key, or tablets refuse to update and the fingerprint in assetlinks.json
  stops matching. Keep two copies somewhere safe.
- **Updates, automatically:** the till's content updates with the website. A new APK (only needed when the app
  itself changes) is built, signed and published by `.github/workflows/android-till.yml` on every push to main that
  touches `android/till/`, or by hand from the Actions tab. It writes `public/apps/hh-till.apk` and `hh-till.json`. From
  APK 2 the app updates itself (`UpdateActivity.java`): each time the till opens it downloads a newer APK in the
  background and installs it the next time the till is opened, before the till starts, so never during a sale. The
  till then closes once; open it again. On Android 12+ only the first update asks (once "Allow from this source", once
  Install); after that updates need no taps. Android 11 asks for one tap each time. Tills on an older APK, without
  this, show an "Update" bar (`src/components/pos/app-update.tsx`) to get there. The workflow needs two repository
  secrets (Settings → Secrets and variables → Actions): `TILL_KEYSTORE_B64` (the key file, base64:
  `base64 -w0 herbal-holland-till.jks`) and `TILL_KEYSTORE_PASSWORD`.
- **Build** (JDK 17+, Android SDK with platform 35 and build-tools 35, Gradle 8.14):

  ```bash
  cd android/till
  ANDROID_HOME=/path/to/sdk TILL_KEYSTORE=/secure/herbal-holland-till.jks TILL_KEYSTORE_PASSWORD=… gradle assembleRelease
  # → app/build/outputs/apk/release/app-release.apk; copy it to public/apps/hh-till.apk
  ```

  Raise `versionCode` (and `versionName`) in `app/build.gradle` for each new APK. For a test server:
  `gradle assembleRelease -Phost=staging.example.com`.
- **Card payments:** Halo Dot tap-on-glass opens the Halo app from the till page as it does in Chrome; nothing extra.

## Herbal Holland Rewards (`shop/`, Google Play)

A Trusted Web Activity like the till, for members: Rewards card, referral credit, stores and learn. Google Play does
not allow cannabis sales, so this build is Rewards only. It opens `/api/app?src=play`, which sets the `hh_play`
cookie; while that cookie is present the proxy sends the shop, basket, checkout, drops, specials, gift and order
pages to `/club`. Links that open the app go through the same address first (`RewardsActivity.java`). The full shop
stays the installed web app (PWA) in the browser.

- **Signing key:** `herbal-holland-shop-upload.jks` (alias `upload`) is the Play upload key, kept by HQ, never in the
  repository. Play App Signing holds the app key: add both fingerprints to `/.well-known/assetlinks.json`.
- **Build** (same tools as the till, but with SDK platform 36: Google Play requires target API 36):

  ```bash
  cd android/shop
  ANDROID_HOME=/path/to/sdk SHOP_KEYSTORE=/secure/herbal-holland-shop-upload.jks SHOP_KEYSTORE_PASSWORD=… gradle bundleRelease
  # → app/build/outputs/bundle/release/app-release.aab; upload it in Play Console
  ```

  Raise `versionCode` for each upload (`-PversionCode=2 -PversionName=1.0.1`).
- **Listing link:** `PLAY_STORE_URL`, set as a Worker secret (`wrangler secret put`), not in `wrangler.jsonc` vars: a var and a secret with one name fail the deploy. Android browsers that open `/app` or `/app/install`
  (where every install QR and every closed page leads) are sent to the Play listing instead of the install page.

The till and the back office install on iPads from Safari (Share → Add to Home Screen) and open full screen with
their own icons.

## Herbal Holland Trade, the rep app (`rep/`, direct download)

A Trusted Web Activity like the till, for wholesale sales reps on their own Android phones, upright. It opens `/rep`:
the day's visits, check-in and check-out with the phone's location, what each shop needs, quantities at trade prices,
trade orders and the rep's sales against targets. Nothing of it lives here, so a web deploy updates every phone.

- **Install:** download `https://shop.herbalholland.com/apps/hh-rep.apk` on the phone, allow "Install unknown apps"
  for the browser once, open the file. Sign in with the email and temporary password from HQ → Trade → Sales reps.
- **Location:** the app holds the Android location permission and answers Chrome when the web app asks where the
  phone is (`DelegationService.java`, the `locationdelegation` library). The phone asks the rep to allow it at the
  first check-in. The position is read only at check-in and check-out, never in the background.
- **Updates:** the same self-update as the till (`UpdateActivity.java`, `/apps/hh-rep.json`). A new APK is built by
  `.github/workflows/android-rep.yml` on a push to main that touches `android/rep/`, signed with the till's key
  (alias `till`, the same repository secrets), so `assetlinks.json` lists `com.herbalholland.rep` with that fingerprint.
- **Build by hand:** as the till, in `android/rep`. It is never published on Google Play.

## Herbal Holland Team, the store staff app (`team/`, direct download)

A Trusted Web Activity like the rep app, for member advisors and managers on their own Android phones, upright. It
opens `/team`: the store's orders to pack, pre-orders and DC deliveries, stock lookup and price checks (camera
barcode scan), counting an open stock take, and push notifications. It never sells, takes payments or refunds: the
server refuses a shift, a sale, a refund or a handover from a phone (`PHONE_DEVICE`).

- **Install:** download `https://shop.herbalholland.com/apps/hh-team.apk` on the phone, allow "Install unknown apps"
  for the browser once, open the file. A manager, owner or HQ user pairs the phone to the store once (`/team/pair`);
  staff then sign in with their till PIN. iPhones add `/team` to the home screen from Safari instead.
- **Notifications:** the app holds the Android notification permission and shows the web app's pushes as its own
  (the `DelegationService` from androidbrowserhelper, with `NotificationPermissionRequestActivity`).
- **Updates:** the same self-update as the till (`UpdateActivity.java`, `/apps/hh-team.json`). A new APK is built by
  `.github/workflows/android-team.yml` on a push to main that touches `android/team/` (or run by hand), signed with
  the till's key (alias `till`, the same repository secrets), so `assetlinks.json` lists `com.herbalholland.team`
  with that fingerprint.
- **Build by hand:** as the till, in `android/team`. It is never published on Google Play.
