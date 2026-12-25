// Storefront primitives on the dark brand surface (ink-950). The shared @/components/ui
// set is tuned for the light back office; these mirror it for the consumer shop.
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { zar } from "@/lib/money";
import { num } from "@/lib/format";

export function Container({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8", className)} {...props} />;
}

export function SectionHead({ eyebrow, title, description, action, className, as: H = "h2" }: { eyebrow?: React.ReactNode; title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; className?: string; as?: "h1" | "h2" | "h3" }) {
  return (
    <div className={cn("mb-6 flex flex-col gap-3 sm:mb-8 sm:flex-row sm:items-end sm:justify-between", className)}>
      <div className="min-w-0 max-w-2xl">
        {eyebrow && (
          <div className="mb-1.5 text-sm font-medium text-ink-400">{eyebrow}</div>
        )}
        <H className={cn("font-display font-bold tracking-tight text-ink-100", H === "h1" ? "text-3xl sm:text-4xl" : "text-2xl sm:text-3xl")}>{title}</H>
        {description && <p className="mt-2 text-[0.95rem] leading-relaxed text-ink-300">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Panel({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-[4px] border border-ink-800", className)} {...props} />;
}

/** A section that opens in place (native details): long pages keep their words without the scroll. `title` is the section's heading. */
export function Fold({ title, open, className, children }: { title: React.ReactNode; open?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <details open={open} className={cn("group/fold border-t border-ink-800", className)}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 text-ink-100 hover:text-white [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="h-4 w-4 shrink-0 text-ink-400 transition-transform group-open/fold:rotate-180" strokeWidth={1.6} aria-hidden />
      </summary>
      <div className="pb-5">{children}</div>
    </details>
  );
}

export type TagTone = "orange" | "green" | "amber" | "red" | "neutral" | "violet" | "solid";
const TAG: Record<TagTone, string> = {
  // Status tones keep a quiet tint; the rest are a thin outline.
  orange: "text-brand-300 ring-brand-500/50",
  green: "bg-leaf-500/10 text-leaf-100 ring-leaf-500/40",
  amber: "bg-amber-500/10 text-amber-100 ring-amber-500/40",
  red: "bg-rose-500/10 text-rose-100 ring-rose-500/45",
  neutral: "text-ink-200 ring-ink-600",
  violet: "text-ink-100 ring-series-4/70",
  solid: "bg-ink-950 text-ink-100 ring-ink-500",
};
export function Tag({ tone = "neutral", icon, className, children }: { tone?: TagTone; icon?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-[2px] px-1.5 py-0.5 text-[0.7rem] font-semibold ring-1 ring-inset", TAG[tone], className)}>
      {icon}
      {children}
    </span>
  );
}

// lucide's Star outline, drawn five times in one SVG (one element instead of ten per rating): 14px stars with 2px gaps.
const STAR =
  "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z";
const STAR_PITCH = 24 + (2 * 24) / 14;
export function Stars({ value, className, label }: { value: number; className?: string; label?: string }) {
  const full = Math.round(value * 2) / 2;
  return (
    <svg
      viewBox={`0 0 ${4 * STAR_PITCH + 24} 24`}
      className={cn("inline-block h-3.5 w-auto shrink-0", className)}
      role="img"
      aria-label={label ?? `${value.toFixed(1)} out of 5 stars`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <path key={i} d={STAR} transform={`translate(${(i - 1) * STAR_PITCH} 0)`} className={i <= full ? "fill-brand-500 text-brand-500" : i - 0.5 === full ? "fill-brand-500/50 text-brand-500" : "text-ink-600"} />
      ))}
    </svg>
  );
}

export function Price({ cents, was, from, className, size = "md" }: { cents: number; was?: number | null; from?: boolean; className?: string; size?: "sm" | "md" | "lg" }) {
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-2", className)}>
      {from && <span className="text-xs font-medium text-ink-400">from</span>}
      <span className={cn("tnum font-display font-semibold text-white", { sm: "text-base", md: "text-lg", lg: "text-3xl" }[size])}>{zar(cents)}</span>
      {was != null && was > cents && (
        <s className={cn("tnum text-ink-400", size === "lg" ? "text-base" : "text-xs")}>
          <span className="sr-only">was </span>
          {zar(was)}
        </s>
      )}
    </span>
  );
}

export function Meter({ value, max, className, label }: { value: number; max: number; className?: string; label?: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div className={cn("h-1.5 w-full overflow-hidden bg-ink-800", className)} role="meter" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={Math.round(max)} aria-label={label}>
      <div className="h-full bg-brand-500 transition-[width] duration-700" style={{ width: `${pct * 100}%` }} />
    </div>
  );
}

export function Callout({ tone = "info", title, icon, children, className }: { tone?: "info" | "warn" | "danger" | "success" | "brand"; title?: React.ReactNode; icon?: React.ReactNode; children?: React.ReactNode; className?: string }) {
  // Plain notices sit between two hairlines; a warning or an error is outlined in its colour and its title takes that colour.
  const loud = tone === "warn" || tone === "danger";
  const ink = { info: "text-ink-100", success: "text-leaf-100", brand: "text-ink-100", warn: "text-amber-100", danger: "text-rose-100" }[tone];
  return (
    <div className={cn("flex gap-3 text-sm text-ink-200", loud ? "rounded-[3px] border px-4 py-3" : "border-y border-ink-700 py-3", tone === "warn" && "border-amber-500/70", tone === "danger" && "border-rose-500/80", className)} role={tone === "danger" ? "alert" : "status"}>
      {icon && <span className={cn("mt-0.5 shrink-0", ink)}>{icon}</span>}
      <div className="min-w-0">
        {title && <div className={cn("font-semibold", ink)}>{title}</div>}
        {children && <div className={cn("leading-relaxed", title ? "mt-0.5" : loud && ink)}>{children}</div>}
      </div>
    </div>
  );
}

/** Dark pagination. `href` builds the URL for a page. */
export function Pager({ page, pageSize, total, href, noun = "results" }: { page: number; pageSize: number; total: number; href: (page: number) => string; noun?: string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return total ? <p className="py-4 text-center text-xs text-ink-400">{num(total)} {noun}</p> : null;
  const link = (p: number, label: string, disabled: boolean) =>
    disabled ? (
      <span className="inline-flex h-11 items-center px-4 text-ink-450" aria-disabled="true">
        {label}
      </span>
    ) : (
      <Link href={href(p)} scroll={false} className="inline-flex h-11 items-center rounded-[3px] border border-ink-600 px-4 font-semibold text-ink-100 transition-colors hover:border-ink-400">
        {label}
      </Link>
    );
  return (
    <nav className="flex items-center justify-between gap-3 py-4 text-sm" aria-label="Pagination">
      {link(page - 1, "Previous", page <= 1)}
      <span className="tnum text-xs text-ink-400">
        Page {page} of {pages} · {num(total)} {noun}
      </span>
      {link(page + 1, "Next", page >= pages)}
    </nav>
  );
}

// ── Forms (dark) ─────────────────────────────────────────────────────────────
export const inputClass =
  "w-full rounded-[3px] border border-ink-700 bg-ink-950 px-3.5 text-base text-ink-100 placeholder:text-ink-450 transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/50 disabled:opacity-50 aria-[invalid=true]:border-rose-500";

export function FieldRow({ label, hint, error, htmlFor, children, className }: { label: React.ReactNode; hint?: React.ReactNode; error?: React.ReactNode; htmlFor?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-[0.8rem] font-semibold text-ink-200">
        {label}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-rose-100" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-400">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextInput({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(inputClass, "h-12", className)} {...props} />;
}

export function SelectInput({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        inputClass,
        "h-12 cursor-pointer appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%23bdb3a9%22 stroke-width=%222.5%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[length:12px] bg-[right_1rem_center] bg-no-repeat pr-10",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function CheckRow({ label, description, className, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode; description?: React.ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-3 py-1.5", className)}>
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded-[2px] accent-brand-500" {...props} />
      <span className="text-sm leading-snug">
        <span className="font-medium text-ink-100">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-ink-400">{description}</span>}
      </span>
    </label>
  );
}

/** Link-styled chip used for filters and tabs; `active` fills it light, like the board's selected tab. */
export function Chip({ href, active, children, className, count }: { href: string; active?: boolean; children: React.ReactNode; className?: string; count?: number }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        "inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[3px] border px-4 text-sm font-semibold transition-colors lg:px-3.5",
        active ? "border-ink-100 bg-ink-100 text-ink-950" : "border-ink-600 text-ink-200 hover:border-ink-400 hover:text-ink-100",
        className,
      )}
    >
      {children}
      {count != null && <span className={cn("tnum text-xs", active ? "text-ink-700" : "text-ink-450")}>{count}</span>}
    </Link>
  );
}
