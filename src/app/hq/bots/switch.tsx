"use client";
import { useOptimistic, useState, useTransition } from "react";
import { setBot } from "./actions";

export function BotSwitch({ bot, name, on, label }: { bot: string; name: string; on: boolean; label?: string }) {
  const [state, setState] = useOptimistic(on);
  const [error, setError] = useState<string>();
  const [, start] = useTransition();
  return (
    <div className="shrink-0 text-right">
      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-medium text-ink-700">
        <span aria-hidden>{state ? "On" : "Off"}</span>
        <input
          type="checkbox"
          role="switch"
          aria-label={label ?? `${name} bot`}
          checked={state}
          onChange={(e) => {
            const next = e.target.checked;
            start(async () => {
              setState(next);
              const r = await setBot(bot, next).catch(() => ({ error: "That didn't save. Try again." }));
              setError(r.error);
            });
          }}
          className="relative h-7 w-12 cursor-pointer appearance-none rounded-full bg-ink-400 transition-colors before:absolute before:left-1 before:top-1 before:h-5 before:w-5 before:rounded-full before:bg-white before:transition-transform checked:bg-leaf-700 checked:before:translate-x-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-950 motion-reduce:transition-none motion-reduce:before:transition-none"
        />
      </label>
      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
    </div>
  );
}
