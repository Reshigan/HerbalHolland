// Loading placeholders shaped like the page they stand in for (the sheen is .hh-skeleton in globals.css, "Motion").
import { cn } from "@/lib/cn";
import { Container } from "./ui";

export function Bone({ className }: { className?: string }) {
  return <div aria-hidden className={cn("hh-skeleton", className)} />;
}

/** A price list's worth of rows, in the list's own columns. */
export function ProductGridSkeleton({ count = 8, className }: { count?: number; className?: string }) {
  return (
    <div className={cn("grid grid-cols-1 gap-x-8 border-t border-ink-800 md:grid-cols-2 xl:grid-cols-3", className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex min-h-16 items-center gap-3 border-b border-ink-800 py-2">
          <Bone className="h-12 w-12 shrink-0 rounded" />
          <div className="min-w-0 flex-1 space-y-2">
            <Bone className="h-5 w-2/3 rounded" />
            <Bone className="h-3 w-1/3 rounded" />
          </div>
          <Bone className="h-6 w-16 rounded" />
        </div>
      ))}
    </div>
  );
}

/** A member page: heading, a line of intro, then a list in one panel. */
export function ListPageSkeleton({ label, rows = 6 }: { label: string; rows?: number }) {
  return (
    <Container className="pt-8" role="status" aria-live="polite" aria-label={label}>
      <Bone className="h-9 w-56" />
      <Bone className="mt-3 h-4 w-full max-w-md" />
      <div className="mt-6 divide-y divide-ink-850 rounded-2xl border border-ink-800">
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className="flex items-center justify-between gap-4 p-4">
            <div className="min-w-0 flex-1 space-y-2">
              <Bone className="h-4 w-2/3" />
              <Bone className="h-3 w-1/3" />
            </div>
            <Bone className="h-5 w-16" />
          </div>
        ))}
      </div>
    </Container>
  );
}
