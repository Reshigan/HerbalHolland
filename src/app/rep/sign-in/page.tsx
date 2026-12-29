import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { InstallSheet } from "@/components/ui/install-sheet";
import { getStaff } from "@/server/auth";
import { RepLoginForm } from "@/app/login/login-form";
import { safePath } from "@/lib/safe-path";

export const metadata = { title: "Sign in" };

/** A sales agent signs in with a mobile number and PIN. */
export default async function RepSignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getStaff()) redirect("/rep");
  const next = safePath((await searchParams).next);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-ink-50 px-6 py-12">
      <div className="w-full max-w-sm">
        <Logo className="mb-8 text-brand-600" />
        <h1 className="font-display text-3xl font-semibold text-ink-950">Wholesale sign in</h1>
        <p className="mb-6 mt-1 text-sm text-ink-500">For sales agents: your mobile number and PIN.</p>
        <RepLoginForm next={next?.startsWith("/rep/") ? next : "/rep"} />
        <p className="mt-6 text-sm text-ink-500">Forgotten your PIN, or is it locked? Ask HQ for a new one.</p>
        <Link href="/login" className="inline-flex min-h-11 items-center text-sm font-medium text-brand-700 hover:underline">Office staff: sign in with email</Link>
      </div>
      <InstallSheet app="trade" />
    </main>
  );
}
