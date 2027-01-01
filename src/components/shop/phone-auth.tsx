"use client";
import Link from "next/link";
import { Fragment, useActionState, useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, KeyRound, LockKeyhole, Mail, MessageSquareText, Smartphone, UserRound } from "lucide-react";
import { authFlow, type AuthState } from "@/server/shop/actions";
import { buttonClass } from "@/components/ui/button";
import { CheckRow, FieldRow, SelectInput, TextInput } from "./ui";
import { displayPhone } from "@/lib/sa";
import { clampDay, daysInMonth, dobValue } from "@/lib/dob";
import { cn } from "@/lib/cn";
import { Turnstile } from "@/components/ui/turnstile";
import { PasskeySignIn } from "./passkey";
import { KEY_TERMS, TERMS_LABEL } from "@/lib/terms";
import { INTERESTS, type InterestKey } from "@/lib/rfm";

type StoreOpt = { id: string; name: string; city: string };
type ShareOffer = { id: string; name: string; wording: string };

const CHANNELS = [
  { key: "WHATSAPP", label: "WhatsApp" },
  { key: "SMS", label: "SMS" },
  { key: "EMAIL", label: "Email" },
  { key: "PUSH", label: "App notifications" },
] as const;

export function PhoneAuth({
  next,
  stores,
  defaultStoreId,
  referral,
  src,
  consentWording,
  partner,
  defaultPhone,
  shareOffers,
  title = "Sign in or join",
  intro = "Use your mobile number, or your password if you set one. New here? It takes one short step.",
  installStep,
  appScreen,
  turnstileSiteKey,
  keyTerms,
}: {
  /** The key terms for the current trading mode (currentKeyTerms); the standing list when not given. */
  keyTerms?: readonly string[];
  next?: string;
  stores: StoreOpt[];
  defaultStoreId?: string | null;
  referral?: { code: string; name: string } | null;
  src?: string;
  consentWording: string;
  /** The partner brand whose link brought them here; `token` is that partner's sealed member details. */
  partner?: { slug: string; name: string; token?: string } | null;
  defaultPhone?: string;
  /** Partner brands the new member can choose to join too. */
  shareOffers?: ShareOffer[];
  title?: string;
  intro?: string;
  /** Show installing the app as the last step of joining (the shop is app only). */
  installStep?: boolean;
  /** Rewards on a phone: the form is the screen (no card around it, a slim progress bar, the main button pinned to the bottom). */
  appScreen?: boolean;
  /** Cloudflare Turnstile on the code-send forms; null when the check is off. */
  turnstileSiteKey?: string | null;
}) {
  const [state, action, pending] = useActionState<AuthState, FormData>(authFlow, { step: "phone" });
  const [byEmail, setByEmail] = useState(false);
  const viaEmail = byEmail || state.values?.by === "email";
  const [byPassword, setByPassword] = useState<boolean | null>(null);
  const viaPassword = byPassword ?? state.values?.by === "password";
  const [botOk, setBotOk] = useState(!turnstileSiteKey);
  const bot = turnstileSiteKey && <Turnstile siteKey={turnstileSiteKey} action="member_code" reset={state} onReady={setBotOk} />;
  useKeyboardFlag(!!appScreen);
  const hidden = (
    <>
      {next && <input type="hidden" name="next" value={next} />}
      {src && <input type="hidden" name="src" value={src} />}
      {partner && <input type="hidden" name="partner" value={partner.slug} />}
      {partner?.token && <input type="hidden" name="t" value={partner.token} />}
      {state.phone && <input type="hidden" name="phone" value={state.phone} />}
    </>
  );

  if (state.step === "done")
    return (
      <div className="rounded-2xl border border-leaf-500/35 bg-leaf-500/10 p-6 text-center" role="status">
        <CheckCircle2 className="mx-auto h-8 w-8 text-leaf-500" />
        <p className="mt-3 font-semibold text-white">You&apos;re signed in.</p>
        <Link href="/club" className={buttonClass("primary", "md", "mt-4")}>
          Go to your Rewards
        </Link>
      </div>
    );

  return (
    <div>
      <Steps at={state.step === "phone" ? 0 : state.step === "code" ? 1 : 2} app={installStep} slim={appScreen} />
      {state.error && (
        <p className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100" role="alert">
          {state.error}
        </p>
      )}

      {state.step === "phone" && (
        <div role="tablist" aria-label="How to sign in" className="mb-5 grid grid-cols-2 gap-1 rounded-full border border-ink-800 bg-ink-900 p-1">
          {[
            { on: !viaPassword, label: "Mobile code", Icon: Smartphone, pick: false },
            { on: viaPassword, label: "Password", Icon: LockKeyhole, pick: true },
          ].map(({ on, label, Icon, pick }) => (
            <button key={label} type="button" role="tab" aria-selected={on} onClick={() => setByPassword(pick)} className={cn("flex h-11 items-center justify-center gap-2 rounded-full text-sm font-semibold", on ? "bg-brand-500 text-ink-950" : "text-ink-400 hover:text-white")}>
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>
      )}

      {state.step === "phone" && viaPassword && (
        <form action={action} className="space-y-4">
          {hidden}
          <input type="hidden" name="intent" value="password" />
          <div>
            <h2 className="font-display text-2xl font-semibold text-white">Sign in with your password</h2>
            <p className="mt-1 text-sm text-ink-400">Use the mobile number or email on your membership.</p>
          </div>
          <FieldRow label="Mobile number or email" htmlFor="auth-identifier" error={state.fields?.identifier}>
            <div className="relative">
              <UserRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <TextInput id="auth-identifier" name="identifier" autoComplete="username" required placeholder="082 123 4567 or you@example.com" defaultValue={state.values?.identifier ?? defaultPhone} className="pl-11" aria-invalid={!!state.fields?.identifier} autoFocus />
            </div>
          </FieldRow>
          <FieldRow label="Password" htmlFor="auth-password" error={state.fields?.password}>
            <div className="relative">
              <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <TextInput id="auth-password" name="password" type="password" autoComplete="current-password" required className="pl-11" aria-invalid={!!state.fields?.password} />
            </div>
          </FieldRow>
          <ActionBar pinned={appScreen}>
            <button disabled={pending} className={buttonClass("primary", "xl", "w-full")}>
              {pending ? "Signing in…" : "Sign in"} <ArrowRight className="h-5 w-5" />
            </button>
          </ActionBar>
          <button type="button" onClick={() => setByPassword(false)} className="mx-auto block h-11 px-4 text-sm font-medium text-ink-400 underline underline-offset-4 hover:text-white">
            Forgot it, or no password yet? Get a code instead
          </button>
          <PasskeySignIn next={next} />
        </form>
      )}

      {state.step === "phone" && !viaPassword && (
        <form action={action} className="space-y-4">
          {hidden}
          <input type="hidden" name="intent" value="send" />
          <div>
            <h2 className="font-display text-2xl font-semibold text-white">{title}</h2>
            <p className={cn("mt-1 text-sm text-ink-400", appScreen && "max-sm:hidden")}>{intro}</p>
            {appScreen && <p className="mt-1 text-sm text-ink-400 sm:hidden">New or returning? Enter your number.</p>}
          </div>
          <FieldRow label={appScreen ? <span className="max-sm:sr-only">Mobile number</span> : "Mobile number"} htmlFor="auth-phone" error={state.fields?.phone} hint={viaEmail ? "Your number is your membership; the code goes to your email." : "We'll send a 6-digit code by SMS."}>
            <div className="relative">
              <Smartphone className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
              <TextInput id="auth-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" required placeholder="082 123 4567" defaultValue={state.values?.phone ?? defaultPhone} className={cn("pl-11 text-lg tracking-wide", appScreen && "max-sm:scroll-mb-28")} aria-invalid={!!state.fields?.phone} autoFocus={!!state.error || !!state.fields?.phone} />
            </div>
          </FieldRow>
          {viaEmail ? (
            <FieldRow label="Email address" htmlFor="auth-email" error={state.fields?.email} hint="New here? Any address you read. Already a member? The email on your account.">
              <div className="relative">
                <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
                <input type="hidden" name="by" value="email" />
                <TextInput id="auth-email" name="email" type="email" inputMode="email" autoComplete="email" required placeholder="you@example.com" defaultValue={state.values?.email} className="pl-11" aria-invalid={!!state.fields?.email} />
              </div>
            </FieldRow>
          ) : (
            <button type="button" onClick={() => setByEmail(true)} className={cn("flex min-h-11 items-center gap-2 text-sm font-medium text-ink-400 hover:text-white", appScreen && "max-sm:hidden")}>
              <Mail className="h-4 w-4" /> Get my code by email instead
            </button>
          )}
          {bot}
          <ActionBar pinned={appScreen}>
            <button disabled={pending || !botOk} className={buttonClass("primary", "xl", "w-full")}>
              {pending ? "Sending…" : "Send my code"} <ArrowRight className="h-5 w-5" />
            </button>
            {appScreen && !viaEmail && (
              <button type="button" onClick={() => setByEmail(true)} className="mx-auto mt-1 block h-11 px-4 text-sm font-medium text-ink-400 underline underline-offset-4 hover:text-white sm:hidden">
                Get my code by email instead
              </button>
            )}
          </ActionBar>
          <PasskeySignIn next={next} />
          <p className="text-center text-xs text-ink-450">
            Adults 18+ only. By continuing you accept our <Link href="/legal/terms" className="underline hover:text-ink-300">terms</Link> and <Link href="/legal/privacy" className="underline hover:text-ink-300">privacy notice</Link>.
          </p>
        </form>
      )}

      {state.step === "code" && <CodeStep state={state} action={action} pending={pending} hidden={hidden} bot={bot} botOk={botOk} pinned={appScreen} />}

      {state.step === "register" && (
        <RegisterStep keyTerms={keyTerms} state={state} action={action} pending={pending} hidden={hidden} stores={stores} defaultStoreId={defaultStoreId} referral={referral} consentWording={consentWording} partner={partner} shareOffers={shareOffers} pinned={appScreen} />
      )}
    </div>
  );
}

/**
 * Marks <html> with `data-kb` while the on-screen keyboard is up (it covers the page without resizing it on iOS and
 * Android Chrome). The pinned ActionBar then drops back into the form, under the field, and is scrolled into sight
 * when it fits on screen together with the field being typed in.
 */
function useKeyboardFlag(on: boolean) {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!on || !vv) return;
    const root = document.documentElement;
    const set = () => {
      const up = vv.scale <= 1 && window.innerHeight - vv.height - vv.offsetTop > 120;
      if (up === root.hasAttribute("data-kb")) return;
      root.toggleAttribute("data-kb", up);
      const bar = document.querySelector("[data-actionbar]")?.getBoundingClientRect();
      const field = document.activeElement?.getBoundingClientRect();
      if (!up || !bar || !field || bar.bottom - field.top + 24 > vv.height) return;
      const over = bar.bottom + 12 - (vv.offsetTop + vv.height);
      if (over > 0) window.scrollBy({ top: over, behavior: "smooth" });
    };
    set();
    vv.addEventListener("resize", set);
    return () => {
      vv.removeEventListener("resize", set);
      root.removeAttribute("data-kb");
    };
  }, [on]);
}

/** A step's main button. Pinned (phones only, `pinned:` in globals.css), it stays at the bottom of the screen above the home indicator, or above the tab bar in the installed app. */
function ActionBar({ pinned, children }: { pinned?: boolean; children: React.ReactNode }) {
  return (
    <div data-actionbar className={cn(pinned && "pinned:fixed pinned:inset-x-0 pinned:bottom-0 pinned:z-40 pinned:border-t pinned:border-ink-850 pinned:bg-ink-950/95 pinned:px-4 pinned:pt-3 pinned:pb-[max(0.75rem,env(safe-area-inset-bottom))] pinned:backdrop-blur app:pinned:bottom-[calc(4rem+env(safe-area-inset-bottom))] app:pinned:pb-3")}>
      {children}
    </div>
  );
}

/** Joining's progress. With the shop app only, installing the app is the last step (src/app/app/install). */
export function Steps({ at, app, slim }: { at: number; app?: boolean; slim?: boolean }) {
  const i = at;
  const labels = app ? ["Number", "Code", "Details", "App"] : ["Number", "Code", "Details"];
  return (
    <>
      {/* Phones: one slim bar instead of the numbered row, which wraps at four steps. */}
      {slim && (
        <div className="mb-5 sm:hidden" role="progressbar" aria-label="Progress" aria-valuemin={1} aria-valuemax={labels.length} aria-valuenow={i + 1} aria-valuetext={`Step ${i + 1} of ${labels.length}: ${labels[i]}`}>
          <div className="flex gap-1.5" aria-hidden>
            {labels.map((l, n) => (
              <span key={l} className={cn("h-1 flex-1 rounded-full", n <= i ? "bg-brand-500" : "bg-ink-800")} />
            ))}
          </div>
          <div className="mt-2 text-xs font-semibold text-ink-400">
            Step {i + 1} of {labels.length}
          </div>
        </div>
      )}
      <ol className={cn("mb-6 flex flex-wrap items-center gap-2 text-xs font-semibold", slim && "max-sm:hidden")} aria-label="Progress">
        {labels.map((l, n) => (
          <li key={l} className="flex items-center gap-2">
            <span className={cn("grid h-6 w-6 place-items-center rounded-full text-[0.68rem]", n < i ? "bg-leaf-500 text-ink-950" : n === i ? "bg-brand-500 text-ink-950" : "bg-ink-800 text-ink-400")} aria-current={n === i ? "step" : undefined}>
              {n + 1}
            </span>
            <span className={n === i ? "text-white" : "text-ink-450"}>{l}</span>
            {n < labels.length - 1 && <span className="mx-1 h-px w-4 bg-ink-700 sm:w-6" />}
          </li>
        ))}
      </ol>
    </>
  );
}

type StepProps = { state: AuthState; action: (f: FormData) => void; pending: boolean; hidden: React.ReactNode; pinned?: boolean };

function CodeStep({ state, action, pending, hidden, bot, botOk, pinned }: StepProps & { bot: React.ReactNode; botOk: boolean }) {
  const [code, setCode] = useState("");
  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-2xl font-semibold text-white">Enter your code</h2>
        <p className="mt-1 text-sm text-ink-400">
          Sent to <strong className="text-ink-100">{state.email ?? (state.phone ? displayPhone(state.phone) : "your phone")}</strong>. It expires in 10 minutes.{state.email && " Not there in a minute? Check your spam folder."}
        </p>
      </div>
      {state.demoCode && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-50">
          <span className="flex items-center gap-2">
            <MessageSquareText className="h-4 w-4" /> Demo mode: your code is <strong className="tnum tracking-widest">{state.demoCode}</strong>
          </span>
          <button type="button" onClick={() => setCode(state.demoCode!)} className="shrink-0 font-semibold underline">
            Fill it in
          </button>
        </div>
      )}
      <form action={action} className="space-y-4">
        {hidden}
        <input type="hidden" name="intent" value="verify" />
        <FieldRow label="6-digit code" htmlFor="auth-code" error={state.fields?.code}>
          <div className="relative">
            <KeyRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <TextInput
              id="auth-code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className={cn("tnum pl-11 text-xl tracking-[0.5em]", pinned && "max-sm:scroll-mb-28")}
              aria-invalid={!!state.fields?.code}
              autoFocus
            />
          </div>
        </FieldRow>
        <ActionBar pinned={pinned}>
          <button disabled={pending || code.length !== 6} className={buttonClass("primary", "xl", "w-full")}>
            {pending ? "Checking…" : "Verify"}
          </button>
        </ActionBar>
      </form>
      <div className="flex items-center justify-between text-sm">
        <form action={action}>
          <input type="hidden" name="intent" value="restart" />
          <button className="min-h-11 font-medium text-ink-400 hover:text-white">Use a different number</button>
        </form>
        <form action={action}>
          {hidden}
          <input type="hidden" name="intent" value="send" />
          {state.email && <input type="hidden" name="by" value="email" />}
          {state.email && <input type="hidden" name="email" value={state.email} />}
          {bot}
          <button disabled={!botOk} className="min-h-11 font-semibold text-brand-400 hover:underline disabled:opacity-50">Send a new code</button>
        </form>
      </div>
    </div>
  );
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * Date of birth as three pickers (day, month, year: no typing, no scrolling a calendar back decades), sent as one
 * `dob` (YYYY-MM-DD). Years run from 18 years ago back; days follow the month. Age is checked again on the server.
 */
function DobPicker({ initial, error }: { initial?: string; error?: string }) {
  const [y0, m0, d0] = /^\d{4}-\d{2}-\d{2}$/.test(initial ?? "") ? initial!.split("-").map(Number) : [0, 0, 0];
  const [day, setDay] = useState(d0);
  const [month, setMonth] = useState(m0);
  const [year, setYear] = useState(y0);
  const top = new Date().getFullYear() - 18;
  const days = daysInMonth(year, month);
  const shown = day && clampDay(year, month, day); // a shorter month moves the day with it (31 → 30), shown and sent alike
  const dob = dobValue(year, month, day);
  const pick = (set: (n: number) => void) => (e: React.ChangeEvent<HTMLSelectElement>) => set(Number(e.target.value));
  return (
    <fieldset>
      <legend className="mb-2 text-[0.8rem] font-semibold text-ink-200">Date of birth</legend>
      <input type="hidden" name="dob" value={dob} />
      <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
        <SelectInput aria-label="Day" value={shown || ""} onChange={pick(setDay)} required aria-invalid={!!error}>
          <option value="" disabled>Day</option>
          {Array.from({ length: days }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
        </SelectInput>
        <SelectInput aria-label="Month" value={month || ""} onChange={pick(setMonth)} required aria-invalid={!!error}>
          <option value="" disabled>Month</option>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </SelectInput>
        <SelectInput aria-label="Year" value={year || ""} onChange={pick(setYear)} required aria-invalid={!!error}>
          <option value="" disabled>Year</option>
          {Array.from({ length: top - 1919 }, (_, i) => top - i).map((n) => <option key={n} value={n}>{n}</option>)}
        </SelectInput>
      </div>
      {error ? <p className="mt-1.5 text-xs font-medium text-rose-100" role="alert">{error}</p> : <p className="mt-1.5 text-xs text-ink-400">We&apos;re for adults 18+. We check your ID once, before your first online order or at your first store visit.</p>}
    </fieldset>
  );
}

function RegisterStep({ keyTerms, state, action, pending, hidden, stores, defaultStoreId, referral, consentWording, partner, shareOffers, pinned }: StepProps & { stores: StoreOpt[]; defaultStoreId?: string | null; referral?: { code: string; name: string } | null; consentWording: string; partner?: { name: string } | null; shareOffers?: ShareOffer[]; keyTerms?: readonly string[] }) {
  const v = state.values ?? {};
  const [seen, setSeen] = useState(state);
  const [answer, setAnswer] = useState(0);
  if (seen !== state) (setSeen(state), setAnswer(answer + 1));
  const cities = useMemo(() => [...new Set(stores.map((s) => s.city))].sort(), [stores]);

  return (
    <form action={action} className="space-y-5">
      {hidden}
      <input type="hidden" name="intent" value="register" />
      {referral && <input type="hidden" name="ref" value={referral.code} />}
      <input type="hidden" name="idType" value="dob" />
      <div>
        <h2 className="font-display text-2xl font-semibold text-white">Welcome: one quick step</h2>
        <p className="mt-1 text-sm text-ink-400">
          Number confirmed: <strong className="text-ink-100">{state.phone ? displayPhone(state.phone) : ""}</strong>. Tell us a little about you to finish joining Herbal Holland Rewards.
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FieldRow label="First name" htmlFor="reg-first" error={state.fields?.firstName}>
          <TextInput id="reg-first" name="firstName" autoComplete="given-name" required maxLength={60} defaultValue={v.firstName} aria-invalid={!!state.fields?.firstName} autoFocus />
        </FieldRow>
        <FieldRow label="Surname" htmlFor="reg-last" error={state.fields?.lastName}>
          <TextInput id="reg-last" name="lastName" autoComplete="family-name" required maxLength={60} defaultValue={v.lastName} aria-invalid={!!state.fields?.lastName} />
        </FieldRow>
        <FieldRow className="sm:col-span-2" label="Email for invoices (optional)" htmlFor="reg-email" error={state.fields?.email} hint="Tax invoices and receipts only, unless you opt in below.">
          <TextInput id="reg-email" name="email" type="email" autoComplete="email" defaultValue={v.email} aria-invalid={!!state.fields?.email} />
        </FieldRow>
        <FieldRow className="sm:col-span-2" label="Create a password" htmlFor="reg-password" error={state.fields?.password} hint="10 characters or more. Sign in with your number or email and this password, or with a code or your fingerprint.">
          <TextInput id="reg-password" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} aria-invalid={!!state.fields?.password} />
        </FieldRow>
      </div>

      {/* Keyed by answer: the form reset after an error empties the lists on screen but not what they hold. */}
      <Fragment key={answer}>
        <DobPicker initial={v.dob} error={state.fields?.dob} />
      </Fragment>

      <FieldRow label="Home store" htmlFor="reg-store" error={state.fields?.homeStoreId} hint="Where you'll usually collect. You can change it any time.">
        {/* Keyed: a select keeps its first default through React's post-action form reset, so it remounts with the store sent. */}
        <SelectInput key={v.homeStoreId} id="reg-store" name="homeStoreId" defaultValue={v.homeStoreId || defaultStoreId || ""} required aria-invalid={!!state.fields?.homeStoreId}>
          <option value="" disabled>
            Choose a store
          </option>
          {cities.map((c) => (
            <optgroup key={c} label={c}>
              {stores
                .filter((s) => s.city === c)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </SelectInput>
      </FieldRow>

      <fieldset className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-4">
        <legend className="px-1 text-[0.8rem] font-semibold text-ink-200">News, drops &amp; offers (optional)</legend>
        <p className="mb-2 text-xs leading-relaxed text-ink-400">{consentWording}</p>
        <div className="grid grid-cols-2 gap-x-4">
          {CHANNELS.map((c) => (
            <CheckRow key={c.key} name={`consent_${c.key}`} label={c.label} defaultChecked={v[`consent_${c.key}`] === "on"} />
          ))}
        </div>
        <div className="mt-3 text-[0.8rem] font-semibold text-ink-200">What are you into? (optional)</div>
        <div className="grid grid-cols-2 gap-x-4">
          {(Object.keys(INTERESTS) as InterestKey[]).map((k) => (
            <CheckRow key={k} name="interest" value={k} label={INTERESTS[k]} defaultChecked={!!v.interests?.split(" ").includes(k)} />
          ))}
        </div>
      </fieldset>

      {!!shareOffers?.length && (
        <fieldset className="hh-surface rounded-2xl border border-ink-800 bg-ink-900/60 p-4">
          <legend className="px-1 text-[0.8rem] font-semibold text-ink-200">Partner brands (optional)</legend>
          {shareOffers.map((o) => (
            <div key={o.id}>
              <CheckRow name="share" value={o.id} label={`Also join ${o.name}`} defaultChecked={!!v.share?.split(" ").includes(o.id)} />
              <p className="mb-2 text-xs leading-relaxed text-ink-400">{o.wording}</p>
            </div>
          ))}
        </fieldset>
      )}

      <div className="rounded-2xl border border-brand-500/30 bg-brand-500/[0.06] p-4" data-testid="key-terms">
        <div className="text-[0.8rem] font-semibold text-white">Before you join: the key membership terms</div>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs leading-relaxed text-ink-300">
          {(keyTerms ?? KEY_TERMS).map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p className="mt-2 text-[0.7rem] text-ink-450">
          Read the full <Link href="/legal/terms" target="_blank" className="underline hover:text-ink-300">membership terms</Link> ({TERMS_LABEL}) and the <Link href="/legal/privacy" target="_blank" className="underline hover:text-ink-300">privacy notice</Link>.
        </p>
      </div>

      <div>
        <CheckRow name="accept" required defaultChecked={v.accept === "on"} label={<>I&apos;m 18 or older and I accept the <Link href="/legal/terms" target="_blank" className="underline">membership terms</Link> and <Link href="/legal/privacy" target="_blank" className="underline">privacy notice</Link>.</>} />
        {state.fields?.accept && <p className="mt-1 text-xs font-medium text-rose-100" role="alert">{state.fields.accept}</p>}
      </div>

      {partner && (
        <p className="rounded-xl bg-brand-500/10 px-4 py-3 text-sm text-brand-200">
          Joining through {partner.name}. We keep a note of that on your membership.{state.prefilled && ` We filled in what ${partner.name} sent. Check it before you join.`}
        </p>
      )}

      {referral && <p className="rounded-xl bg-brand-500/10 px-4 py-3 text-sm text-brand-200">Invited by {referral.name}. You&apos;ll both get bonus points after your first purchase.</p>}

      <ActionBar pinned={pinned}>
        <button disabled={pending} className={buttonClass("primary", "xl", "w-full")}>
          {pending ? "Creating your account…" : "Join and continue"} <ArrowRight className="h-5 w-5" />
        </button>
      </ActionBar>
    </form>
  );
}
