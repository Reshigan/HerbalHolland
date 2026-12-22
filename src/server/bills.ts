// Monthly store bills (rent, electricity, water and sewage...): an expense marked "Repeats every month" is booked again
// each month by the nightly job. The latest copy carries the flag, so removing that one stops the bill.
import { db } from "./db";
import { SYSTEM, audit } from "./audit";
import { reportFailure } from "./alerts";
import { dayKey } from "@/lib/format";

/** The next month's due day: the same day of the month, or the last day of a shorter month. Days are YYYY-MM-DD. */
export function nextDue(day: string, dayOfMonth = Number(day.slice(8))) {
  const [y, m] = day.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // m counts from 1, so this is the month after `day`
  return new Date(Date.UTC(y, m, Math.min(dayOfMonth, last))).toISOString().slice(0, 10);
}

/**
 * Books every repeating bill that has fallen due, one copy per missed month. A copy's id holds the bill's own day of
 * the month (a bill of the 31st goes back to the 31st after February), the first expense and the month, so a doubled
 * run can't book the same month twice: the second batch fails on the id and changes nothing.
 */
export async function bookRepeatingBills(now = new Date()) {
  const today = dayKey(now);
  const bills = await db.expense.findMany({ where: { repeats: true, store: { status: { not: "CLOSED" } } } });
  let booked = 0;
  let failed = 0;
  for (const bill of bills) {
    const [, own, first] = /^bill_(\d\d)_(.+)_\d{4}-\d\d$/.exec(bill.id) ?? [null, dayKey(bill.date).slice(8), bill.id];
    try {
      let last = bill;
      for (let due = nextDue(dayKey(bill.date), Number(own)); due <= today; due = nextDue(due, Number(own))) {
        const { storeId, category, description, supplier, amountCents, vatCents, createdById } = last;
        const id = `bill_${own}_${first}_${due.slice(0, 7)}`;
        const [copy] = await db.$transaction([
          db.expense.create({
            data: {
              id,
              date: new Date(`${due}T12:00:00+02:00`), // midday SAST, as the expenses form saves it
              storeId, category, description, supplier, amountCents, vatCents, createdById,
              repeats: true,
            },
          }),
          db.expense.update({ where: { id: last.id }, data: { repeats: false } }),
          // Queued in the batch (queuePosting runs on its own): a run that stops here can't leave a bill off the ledger.
          db.ledgerQueue.create({ data: { source: "expense", sourceId: id, queuedAt: new Date() } }),
          audit(db, SYSTEM, "expense.repeat", { storeId, entity: "Expense", entityId: id, data: { from: last.id, category, amountCents, date: due } }),
        ]);
        last = copy;
        booked++;
      }
    } catch (e) {
      // Booked by another run, or removed, since the list was read: nothing to do.
      if (["P2002", "P2025"].includes((e as { code?: string }).code ?? "")) continue;
      failed++;
      await reportFailure(e, "cron bookRepeatingBills");
    }
  }
  return { booked, failed };
}
