// The rep's customers: the trade accounts HQ gave them, each with what it owes and a button to start a visit.
import Link from "next/link";
import { Phone } from "lucide-react";
import { requireRep, repAccounts } from "@/server/trade/visits";
import { tradeBalance } from "@/server/trade/ledger";
import { accountMonth, thisMonth } from "@/server/trade/targets";
import { AccountStatusTag } from "@/components/trade/status";
import { buttonClass } from "@/components/ui/button";
import { zar, zarWhole } from "@/lib/money";
import { TRADE_KINDS } from "@/lib/trade";

export const metadata = { title: "Customers" };

export default async function RepCustomers() {
  const user = await requireRep();
  const accounts = await repAccounts(user.id);
  const [balances, month] = await Promise.all([Promise.all(accounts.map((a) => tradeBalance(a.id))), accountMonth(accounts.map((a) => a.id), thisMonth())]);
  return (
    <>
      <h1 className="font-display text-2xl font-semibold text-white">Customers</h1>
      <ul className="mt-5 space-y-3">
        {accounts.map((a, i) => (
          <li key={a.id} id={a.id} className="rounded-2xl border border-ink-800 bg-ink-900 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold text-white">{a.name}</p>
                <p className="mt-0.5 text-sm text-ink-300">{TRADE_KINDS[a.kind]} · {a.addressLine}, {a.city}</p>
              </div>
              <AccountStatusTag status={a.status} />
            </div>
            <p className="tnum mt-3 text-sm text-ink-300">
              {a.number} · {a.terms === "ACCOUNT" ? "On account" : "Prepaid"} · owes <span className="text-white">{zar(Math.max(0, balances[i]))}</span>
            </p>
            <MonthLine name={a.name} {...month.get(a.id)!} />
            <div className="mt-4 flex gap-2">
              <Link href={`/rep/visits/new?account=${a.id}`} className={buttonClass("primary", "md", "flex-1")}>Visit</Link>
              {a.phone && (
                <a href={`tel:${a.phone}`} className={buttonClass("outline-dark", "md")} aria-label={`Call ${a.name}`}>
                  <Phone className="h-4 w-4" aria-hidden />
                  Call
                </a>
              )}
            </div>
          </li>
        ))}
        {!accounts.length && (
          <li className="rounded-2xl border border-dashed border-ink-700 p-6 text-sm text-ink-300">
            No customers yet. HQ gives you an account once a shop&apos;s trade application is approved. Until then, add the shop as a visit and keep its details and quantities there.
          </li>
        )}
      </ul>
    </>
  );
}

/** What the customer bought this month, against HQ's target for it when there is one. */
function MonthLine({ name, salesCents, targetCents }: { name: string; salesCents: number; targetCents: number }) {
  const pct = targetCents > 0 ? Math.round((salesCents / targetCents) * 100) : null;
  return (
    <div className="mt-1">
      <p className="tnum text-sm text-ink-300">
        This month <span className="text-white">{zarWhole(Math.round(salesCents / 100) * 100)}</span>
        {pct != null && ` of ${zarWhole(targetCents)} (${pct}%)`} ex VAT
      </p>
      {pct != null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink-800" role="progressbar" aria-valuenow={Math.min(100, pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`${name}: this month against target`}>
          <div className="h-full rounded-full bg-brand-500" style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
      )}
    </div>
  );
}
