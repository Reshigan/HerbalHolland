// Herbal Holland is app only: the proxy sends a browser to /app, which shows this screen with the way to install.
// Android and desktop installs share cookies with the browser, so once the app is installed the `hh_app` cookie lets
// that browser past the proxy too; the wall stays in the layouts for that case. Switched on by APP_ONLY=true
// (wrangler.jsonc); the pages a browser may still open are in appOnlyOpen.
import Link from "next/link";
import { Mark } from "@/components/brand/logo";
import { InstallPrompt } from "@/components/ui/install-prompt";
import { ServiceWorker } from "@/components/ui/service-worker";
import { MEMBER_APK_PATH } from "@/lib/install";
import { APP_URL } from "@/server/email-templates";
import { AppOnlyGate } from "./app-only-gate";
import { QrCode } from "./qr";

export function AppOnlyWall() {
  return (
    <AppOnlyGate>
      <AppOnlyScreen />
    </AppOnlyGate>
  );
}

/**
 * An Android phone in a browser: the full app as a download from us, and the Rewards-only app on Google Play (which
 * doesn't carry the shop) as the second choice. `version` is MEMBER_APK, `play` is PLAY_STORE_URL.
 */
export function AndroidGet({ version, play }: { version: string; play?: string }) {
  return (
    <main data-testid="android-get" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 px-4 py-10">
      <Mark className="h-12 w-12 text-brand-500" />
      <div>
        <h1 className="font-display text-2xl font-semibold text-white">Get the Herbal Holland app</h1>
        <p className="mt-2 text-ink-300">The shop, your Rewards card, drops and orders, in one app. Adults 18+.</p>
      </div>
      <div className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/70 p-4">
        <a href={MEMBER_APK_PATH} download className="flex h-12 items-center justify-center rounded-[3px] bg-brand-500 font-semibold text-ink-950 active:bg-brand-400">
          Download for Android
        </a>
        <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-ink-300">
          <li>Tap Download, then open the file when it finishes</li>
          <li>If your phone asks, allow your browser to install apps</li>
          <li>Tap Install, then open Herbal Holland</li>
        </ol>
        <p className="mt-3 text-xs text-ink-400">Version {version}, direct from Herbal Holland.</p>
      </div>
      {play && (
        <p className="text-sm text-ink-400">
          Only want your Rewards card?{" "}
          <a href={play} className="font-semibold text-brand-400 underline underline-offset-2">
            Get Herbal Holland Rewards on Google Play
          </a>
          . It has no shop.
        </p>
      )}
    </main>
  );
}

export function AppOnlyScreen() {
  return (
    <main data-testid="app-only" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 px-4 py-10">
      <Mark className="h-12 w-12 text-brand-500" />
      <div>
        <h1 className="font-display text-2xl font-semibold text-white">Herbal Holland lives in the app</h1>
        <p className="mt-2 text-ink-300">The shop, your Rewards card, drops and orders are all in the app. Install it to carry on. Adults 18+.</p>
      </div>
      {/* /app renders without the shop chrome, so the worker (an install criterion in older Chrome) is registered here too. */}
      <ServiceWorker src="/rewards-sw.js" scope="/" />
      <InstallPrompt app="rewards" variant="card" required />
      <div className="hidden items-center gap-4 hh-surface rounded-2xl border border-ink-800 bg-ink-900/70 p-4 lg:flex">
        <QrCode value={`${APP_URL()}/club`} label="QR code to open Herbal Holland on your phone" className="h-28 w-28 shrink-0" />
        <p className="text-sm text-ink-300">On a computer? Scan this with your phone to install the app there.</p>
      </div>
      <p className="text-sm text-ink-400">
        New here?{" "}
        <Link href="/club/join" className="font-semibold text-brand-400 underline underline-offset-2">
          Join Rewards
        </Link>{" "}
        first: it takes a minute, and we&apos;ll walk you through adding the app at the end.
      </p>
    </main>
  );
}
