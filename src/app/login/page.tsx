import Link from "next/link";
import { Lockup } from "@/components/brand/logo";
import { Scene } from "@/components/brand/scene";
import { DEMO_PASSWORD } from "@/lib/password";
import { LoginForm, RepLoginForm, DemoLogin } from "./login-form";

export const metadata = { title: "Sign in", robots: { index: false, follow: false } };

const DEMO = [
  { email: "hq@herbalholland.com", label: "HQ administrator", sub: "Network, catalogue, marketing, compliance" },
  { email: "area.gpn@herbalholland.com", label: "Area manager", sub: "Tshwane & North region" },
  { email: "thabo@mokoenaretail.co.za", label: "Franchise owner", sub: "Mokoena Retail · Hatfield & Brooklyn" },
  { email: "books@mokoenaretail.co.za", label: "Accountant", sub: "Mokoena Retail's books" },
  { email: "manager.pta01@herbalholland.com", label: "Store manager", sub: "Hatfield · responsible dispenser" },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; denied?: string; reset?: string }> }) {
  const sp = await searchParams;
  const demo = process.env.DEMO_MODE === "true";
  const rep = /^\/rep(?![\w-])/.test(sp.next ?? ""); // the sales agents' app: mobile number and PIN
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="relative isolate hidden overflow-hidden bg-ink-950 p-12 text-ink-100 lg:flex lg:flex-col lg:justify-between">
        <Scene src="/scenes/login" eager widths={[720, 1200]} sizes="55vw" scrim="bg-gradient-to-b from-ink-950/75 via-ink-950/55 to-ink-950/90" />
        <div className="eyebrow text-brand-500">Herbal Holland platform</div>
        <div className="hh-frame mx-auto flex aspect-[4/5] w-full max-w-md items-center justify-center rounded-md p-10">
          <Lockup spin className="h-full w-full text-[2.6rem] [&>svg]:h-[52%]" />
        </div>
        <p className="max-w-md font-display text-2xl font-light leading-snug text-ink-200">
          One platform for every store: <span className="font-semibold text-white">tills, stock, buying, money and members</span>.
        </p>
      </section>
      <section className="flex items-center justify-center bg-ink-50 px-6 py-12">
        <div className="w-full max-w-sm">
          <h1 className="font-display text-3xl font-semibold text-ink-950">{rep ? "Wholesale sign in" : "Sign in"}</h1>
          <p className="mb-6 mt-1 text-sm text-ink-500">{rep ? "For sales agents: your mobile number and PIN." : "Back office and HQ console. Member advisors sign in at the till with their PIN."}</p>
          {sp.denied && <p className="mb-4 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-700">Your account doesn&apos;t have access to that page.</p>}
          {sp.reset && <p className="mb-4 rounded-xl bg-leaf-50 px-4 py-3 text-sm text-leaf-700">Your password is saved. Sign in with it below.</p>}
          {rep ? <RepLoginForm next={sp.next!} /> : <LoginForm next={sp.next} />}
          {rep ? (
            <div className="mt-6 space-y-1 text-sm text-ink-500">
              <p>Forgotten your PIN, or is it locked? Ask HQ for a new one.</p>
              <Link href="/login" className="inline-flex min-h-11 items-center font-medium text-brand-700 hover:underline">Office staff: sign in with email</Link>
            </div>
          ) : (
          <>
          <Link href="/login?next=/rep" className="mt-4 flex min-h-11 items-center justify-center rounded-full border border-ink-200 text-sm font-medium text-ink-800 hover:bg-ink-100">Sales agent? Use mobile number and PIN</Link>
          <div className="mt-6 flex justify-between text-sm">
            <Link href="/login/forgot" className="font-medium text-brand-700 hover:underline">Forgot your password?</Link>
            <Link href="/pos" className="text-ink-500 hover:text-ink-800">Open the POS →</Link>
          </div>
          </>
          )}
          {demo && (
            <div className="mt-10">
              <div className="eyebrow mb-2">Demo access · password “{DEMO_PASSWORD}”</div>
              <div className="grid gap-2">
                {DEMO.map((d) => (
                  <DemoLogin key={d.email} {...d} />
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
