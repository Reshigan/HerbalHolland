"use client";
// useActionState for a form that must not lose what was typed: a save that can't reach the server (no signal, a dropped
// connection) comes back as an error on the form, where it would otherwise throw the whole page to its error screen.
import { useActionState, useEffect, useRef, useState, useTransition } from "react";

type Result = { ok?: string | boolean; error?: string; at?: number };
export const OFFLINE = "No connection, so this may not have saved. What you typed is still here: check your signal and try again.";
/** fetch() rejects with a TypeError when the request never got through; anything the server throws is another kind. */
export const notSent = (e: unknown) => e instanceof TypeError;
/** A save's confirmation whose form has gone (the refresh moved the row on): SavedToast shows it. */
export const SAVED_EVENT = "hh:saved";

/** `formAction` is for the form's `action` prop, used only before hydration; after it, call `submit` from onSubmit. */
export function useServerForm<S extends Result>(action: (state: S, fd: FormData) => Promise<S>) {
  const [posted, formAction] = useActionState(action as (state: Awaited<S>, fd: FormData) => Promise<S>, {} as Awaited<S>);
  const [later, setLater] = useState<S | null>(null);
  const [pending, start] = useTransition();
  const state: S = later ?? posted;
  // The confirmation waits for the page's refresh, or for the form to go. Said any earlier, people type the next entry
  // into a form the refresh is about to clear.
  const saved = useRef<string | null>(null);
  const gone = useRef(false);
  const announce = () => {
    const detail = saved.current;
    saved.current = null;
    if (detail) setTimeout(() => window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail })), 700);
  };
  useEffect(() => {
    if (!pending) announce();
  }, [pending]);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      announce();
    };
  }, []);
  const submit = (fd: FormData) =>
    start(async () => {
      let r: S;
      try {
        r = await action(state, fd);
      } catch (e) {
        if (!notSent(e)) throw e; // a redirect, or a real fault: for the router and the error screen
        r = { error: OFFLINE, at: Date.now() } as S;
      }
      start(() => setLater(r));
      if (typeof r?.ok !== "string") return;
      saved.current = r.ok;
      if (gone.current) announce();
    });
  return { state, submit, formAction, pending };
}
