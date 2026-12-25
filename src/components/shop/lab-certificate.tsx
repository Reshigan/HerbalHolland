// The batch's lab certificate as a panel: the numbers a member reads first (THC, CBD, packed, tested by), the safety
// panels with their PASS marks, and the door to the full public certificate at /batch/[code].
import Link from "next/link";
import { SAFETY_PANELS, SafetyResult, type LabResults } from "./product-parts";
import { fmtDate } from "@/lib/format";

export type CertificateBatch = { code: string; labName: string | null; coaRef: string | null; packedAt: Date; expiresAt: Date | null; supplier: string };

export function LabCertificate({ batch, lab, potency, className }: { batch: CertificateBatch; lab: LabResults | null; potency: { label: string; value: string | null }[]; className?: string }) {
  const panels = SAFETY_PANELS.filter((s) => lab?.[s.key] != null);
  const passed = panels.filter((s) => String(lab?.[s.key]).toUpperCase() === "PASS").length;
  const shown = potency.filter((p) => p.value);
  return (
    <section aria-labelledby="lab" className={className}>
      <div className="flex flex-wrap items-end justify-between gap-x-3">
        <div>
          <div className="text-sm text-ink-400">This batch</div>
          <h2 id="lab" className="menu-name mt-1 text-2xl text-ink-100">
            Certificate of analysis
          </h2>
        </div>
        <Link href={`/batch/${batch.code}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-ink-100 underline underline-offset-4 hover:text-brand-400">
          Full certificate
        </Link>
      </div>
      <div className="mt-4 grid grid-cols-1 gap-x-10 gap-y-6 sm:grid-cols-2">
        <div>
          <div className="text-sm text-ink-400">Batch</div>
          <div className="menu-price mt-0.5 break-all text-3xl text-ink-100">{batch.code}</div>
          <dl className="mt-3 divide-y divide-ink-700 border-y border-ink-700 text-sm">
            {(
              [
                ...shown.map((p) => [p.label, p.value]),
                ["Tested by", batch.labName],
                ["Certificate no.", batch.coaRef],
                ["Packed", fmtDate(batch.packedAt)],
                ["Best before", batch.expiresAt ? fmtDate(batch.expiresAt) : null],
                ["Grown / made by", batch.supplier],
              ] as [string, string | null][]
            )
              .filter(([, v]) => v)
              .map(([k, v], i) => (
                <div key={k} className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="text-ink-300">{k}</dt>
                  <dd className={i < shown.length ? "menu-price text-lg text-ink-100" : "text-right font-medium text-ink-100"}>{v}</dd>
                </div>
              ))}
          </dl>
        </div>
        <div>
          <div className="flex items-baseline justify-between gap-3">
            <h3 className="menu-name text-lg text-ink-100">Safety panels</h3>
            {panels.length > 0 && (
              <span className="tnum text-sm text-ink-300">
                {passed} of {panels.length} passed
              </span>
            )}
          </div>
            {panels.length ? (
              <ul className="mt-3 divide-y divide-ink-700 border-y border-ink-700">
                {panels.map((s) => (
                  <li key={s.key} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span>
                      <span className="block text-ink-100">{s.label}</span>
                      <span className="block text-xs text-ink-400">{s.what}</span>
                    </span>
                    <SafetyResult value={lab?.[s.key] as string} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm text-ink-400">The full panel is on the certificate.</p>
            )}
            {lab?.moisturePct != null && <p className="tnum mt-3 text-xs text-ink-400">Moisture {lab.moisturePct}%</p>}
        </div>
      </div>
    </section>
  );
}
