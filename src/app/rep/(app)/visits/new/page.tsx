// A new visit: to one of the rep's accounts (one tap), or to a shop that has no account yet.
import { requireRep, repAccounts } from "@/server/trade/visits";
import { TRADE_KINDS } from "@/lib/trade";
import { dayKey } from "@/lib/format";
import { isDay } from "@/lib/rep";
import { startVisit } from "../../actions";
import { RepForm } from "../../ui";
import { inputClass } from "../../styles";

export const metadata = { title: "Add a visit" };

export default async function NewVisit({ searchParams }: { searchParams: Promise<{ day?: string; account?: string }> }) {
  const user = await requireRep();
  const sp = await searchParams;
  const day = isDay(sp.day) ? sp.day : dayKey(new Date());
  const accounts = await repAccounts(user.id);
  return (
    <>
      <h1 className="font-display text-2xl font-semibold text-white">Add a visit</h1>
      {accounts.length > 0 && (
        <RepForm action={startVisit} submit="Start with this customer" className="mt-6">
          <input type="hidden" name="day" value={day} />
          <label htmlFor="accountId" className="text-sm text-ink-300">One of your customers</label>
          <select id="accountId" name="accountId" required defaultValue={sp.account ?? ""} className={`${inputClass} mt-1`}>
            <option value="" disabled>Choose a customer</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}, {a.city}</option>
            ))}
          </select>
        </RepForm>
      )}
      <RepForm action={startVisit} submit="Start with this shop" variant={accounts.length ? "outline-dark" : "primary"} className="mt-10">
        <input type="hidden" name="day" value={day} />
        <h2 className="font-display text-lg font-semibold text-white">A shop without an account</h2>
        <div className="mt-3 space-y-3">
          <div>
            <label htmlFor="storeName" className="text-sm text-ink-300">Shop name</label>
            <input id="storeName" name="storeName" required minLength={2} maxLength={120} className={`${inputClass} mt-1`} />
          </div>
          <div>
            <label htmlFor="kind" className="text-sm text-ink-300">Kind of business</label>
            <select id="kind" name="kind" defaultValue="RETAILER" className={`${inputClass} mt-1`}>
              {Object.entries(TRADE_KINDS).map(([k, label]) => (
                <option key={k} value={k}>{String(label)}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="city" className="text-sm text-ink-300">Town or suburb</label>
            <input id="city" name="city" maxLength={80} className={`${inputClass} mt-1`} />
          </div>
        </div>
      </RepForm>
    </>
  );
}
