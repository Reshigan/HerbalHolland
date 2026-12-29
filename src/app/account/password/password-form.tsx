"use client";
import { useActionState } from "react";
import { changePassword, type PasswordState } from "./actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Notice } from "@/components/ui/page";

/** `pin`: a sales agent, who signs in with a mobile number and a 6-digit PIN. */
export function PasswordForm({ pin = false }: { pin?: boolean }) {
  const what = pin ? "PIN" : "password";
  const digits = pin ? ({ inputMode: "numeric", pattern: "\\d{6}", maxLength: 6 } as const) : {};
  const [state, action, pending] = useActionState<PasswordState, FormData>(changePassword, {});
  const err = (f: PasswordState["field"]) => (state.field === f ? state.error : undefined);
  return (
    <form action={action} className="space-y-4">
      {state.error && !state.field && <Notice tone="danger">{state.error}</Notice>}
      <Field label={`Current ${what}`} htmlFor="current" error={err("current")}>
        <Input id="current" name="current" type="password" autoComplete="current-password" required aria-invalid={!!err("current")} {...digits} />
      </Field>
      <Field label={`New ${what}`} htmlFor="next" hint={pin ? "6 digits. Not a run like 123456, and not part of your number." : "At least 10 characters, without your name or email. A short sentence works well."} error={err("next")}>
        <Input id="next" name="next" type="password" autoComplete="new-password" minLength={pin ? 6 : 10} required aria-invalid={!!err("next")} {...digits} />
      </Field>
      <Field label={`Confirm new ${what}`} htmlFor="confirm" error={err("confirm")}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required aria-invalid={!!err("confirm")} {...digits} />
      </Field>
      <Button className="w-full" size="lg" disabled={pending}>
        {pending ? "Saving…" : `Save ${what}`}
      </Button>
    </form>
  );
}
