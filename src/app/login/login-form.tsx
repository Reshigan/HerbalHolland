"use client";
import { useActionState, useState } from "react";
import { login, type LoginState } from "./actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/page";

/** A sales agent's sign-in: the mobile number and 6-digit PIN HQ gave them. Same action as everyone else's. */
export function RepLoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="rep" value="1" />
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      <Field label="Mobile number" htmlFor="email">
        <Input id="email" name="email" type="tel" inputMode="tel" autoComplete="username" required placeholder="082 123 4567" defaultValue={state.email} />
      </Field>
      <Field label="6-digit PIN" htmlFor="password">
        <Input id="password" name="password" type={show ? "text" : "password"} inputMode="numeric" maxLength={6} autoComplete="current-password" required />
        <label className="mt-2 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show PIN</label>
      </Field>
      <Button className="w-full" size="lg" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const [show, setShow] = useState(false);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next ?? ""} />
      {state.error && <Notice tone="danger">{state.error}</Notice>}
      <Field label="Work email" htmlFor="email">
        <Input id="email" name="email" type="text" inputMode="email" autoCapitalize="none" autoCorrect="off" autoComplete="username" required placeholder="you@herbalholland.com" defaultValue={state.email} />
      </Field>
      <Field label="Password" htmlFor="password">
        <Input id="password" name="password" type={show ? "text" : "password"} autoComplete="current-password" required />
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password</label>
      </Field>
      <Button className="w-full" size="lg" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}

export function DemoLogin({ email, label, sub }: { email: string; label: string; sub: string }) {
  const [, action, pending] = useActionState<LoginState, FormData>(login, {});
  return (
    <form action={action}>
      <input type="hidden" name="email" value={email} />
      <input type="hidden" name="demo" value="1" />
      <button disabled={pending} className="w-full rounded-xl border border-ink-150 bg-white px-3.5 py-2.5 text-left transition hover:border-brand-300 hover:bg-brand-50 disabled:opacity-60">
        <div className="text-sm font-semibold text-ink-900">{label}</div>
        <div className="text-xs text-ink-500">{sub}</div>
      </button>
    </form>
  );
}
