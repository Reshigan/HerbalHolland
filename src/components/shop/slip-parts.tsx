import { cn } from "@/lib/cn";

/* The till slip's parts, shared by the bag and checkout: a line with a dotted leader, a plain notice between hairlines,
   and the classes for its square controls. No hooks, so server pages and the client checkout form both use them. */

/** The one primary action: full width, orange, nearly square. */
export const slipButton =
  "menu-name flex min-h-14 w-full items-center justify-center rounded-[3px] bg-brand-500 px-4 py-2 text-center text-xl text-ink-950 transition-colors hover:bg-brand-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-100 disabled:cursor-not-allowed disabled:opacity-45";
/** A small secondary button beside a field (Apply, Redeem). */
export const slipButtonQuiet =
  "inline-flex h-11 shrink-0 items-center justify-center rounded-[3px] border border-ink-600 px-4 text-sm font-semibold text-ink-100 transition-colors hover:border-ink-100 disabled:opacity-50";
/** A quiet underlined text control. Give it a height (h-11) where it stands alone. */
export const slipLink = "font-medium text-ink-100 underline decoration-ink-400 underline-offset-4 hover:decoration-ink-100";
/** Over `inputClass`: the slip's square corners and a flat ground. */
export const slipInput = "rounded-[3px] border-ink-600 bg-transparent focus:ring-2";

/** The dotted leader, as .slip-leader but with no minimum width, so it vanishes when a long name wraps. */
export const slipLeader = "mx-2 mb-[0.3em] flex-1 basis-0 self-end border-b border-dotted border-ink-600";

/** A slip line: what, a dotted leader, how much. `size` lg is the total. */
export function SlipLine({ label, amount, size = "md", tone, className }: { label: React.ReactNode; amount: React.ReactNode; size?: "sm" | "md" | "lg"; tone?: "saving"; className?: string }) {
  return (
    <div className={cn("flex items-baseline", size === "sm" ? "text-xs text-ink-400" : size === "lg" ? "text-ink-100" : tone === "saving" ? "text-[0.9375rem] text-leaf-100" : "text-[0.9375rem] text-ink-100", className)}>
      <span className={cn("min-w-0", size === "lg" && "menu-name text-[2.5rem] font-black")}>{label}</span>
      <span aria-hidden className={slipLeader} />
      <span className={cn("shrink-0", size === "lg" ? "menu-price text-[2.5rem] font-black" : size === "sm" ? "tnum" : "tnum font-semibold")}>{amount}</span>
    </div>
  );
}

/** A notice as a plain block under a hairline: a title line and its words. No box, no icon. */
export function SlipNote({ tone = "plain", title, children, className, role, id }: { tone?: "plain" | "warn" | "danger" | "success" | "brand"; title?: React.ReactNode; children?: React.ReactNode; className?: string; role?: "status" | "alert"; id?: string }) {
  const t = { plain: "text-ink-100", warn: "text-amber-100", danger: "text-rose-100", success: "text-leaf-100", brand: "text-brand-500" }[tone];
  return (
    <div id={id} role={role} className={cn("border-t border-ink-700 py-3.5 text-sm leading-relaxed text-ink-300", className)}>
      {title && <div className={cn("font-semibold", t)}>{title}</div>}
      {children != null && <div className={cn(!title && tone !== "plain" && t)}>{children}</div>}
    </div>
  );
}

/** A plain row: a small label over a value in menu type, an optional control at the right. */
export function SlipRow({ label, value, sub, action, className }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-4 border-t border-ink-700 py-3.5", className)}>
      <div className="min-w-0">
        <div className="text-[0.8125rem] text-ink-300">{label}</div>
        <div className="menu-name mt-1 text-[1.375rem] text-ink-100">{value}</div>
        {sub && <div className="mt-1 text-[0.8125rem] text-ink-400">{sub}</div>}
      </div>
      {action}
    </div>
  );
}
