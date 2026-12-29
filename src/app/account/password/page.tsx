import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { getStaffChangingPassword, homeFor } from "@/server/auth";
import { PasswordForm } from "./password-form";

export const metadata = { title: "Your password", robots: { index: false, follow: false } };

export default async function PasswordPage() {
  const user = await getStaffChangingPassword();
  if (!user) redirect("/login");
  const forced = user.mustChangePassword;
  const pin = !!user.phone && user.role === "TRADE_REP";
  const what = pin ? "PIN" : "password";
  return (
    <main className="flex min-h-screen items-center justify-center bg-ink-50 px-4 py-12">
      <div className="w-full max-w-sm">
        <Logo className="mb-8 text-brand-600" />
        <h1 className="font-display text-3xl font-semibold text-ink-950">{forced ? `Choose your own ${what}` : `Change your ${what}`}</h1>
        <p className="mb-6 mt-1 text-sm text-ink-500">
          {forced
            ? `Welcome, ${user.name.split(" ")[0]}. You signed in with a temporary ${what}. Replace it before you continue.`
            : "You'll stay signed in here; other devices are signed out."}
        </p>
        <PasswordForm pin={pin} />
        <div className="mt-6 flex justify-between text-sm">
          {!forced && <Link href={await homeFor(user)} className="-my-3 py-3 text-ink-500 hover:text-ink-800">← Back</Link>}
          <form action={pin ? "/logout?rep" : "/logout"} method="post" className="ml-auto">
            <button className="-my-3 py-3 text-ink-500 hover:text-ink-800">Sign out</button>
          </form>
        </div>
      </div>
    </main>
  );
}
