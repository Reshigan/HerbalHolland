// Replenishment forecast: what a store will sell of an item over the coming days, worked out from its own sales.
// The model follows the sales rather than averaging them flat:
//  - recent days weigh more than old ones (a sale HALF_LIFE days ago counts half of one yesterday), so a line that is
//    picking up or dying off moves the forecast within days;
//  - each weekday has its own share (a Friday is not a Tuesday), read from up to eight weeks and pulled towards
//    "an ordinary day" while there are few samples of it;
//  - days before the store stocked the item, and the days its shelf stood empty, are left out: no sale on those days
//    says nothing about demand;
//  - under two weeks of history the forecast is damped, so a launch-week rush doesn't order a month of it;
//  - safety stock covers how far actual days strayed from the forecast, over the lead time.
// Used for the suggested order quantity on the replenishment screen and by the reorder bot.
export const FORECAST_WINDOW = 56;
const HALF_LIFE = 10;
const FULL_HISTORY = 14;
const DAY = 86_400_000;

export type ForecastOpts = {
  leadDays?: number;
  serviceZ?: number;
  /** The last day in `daily` (YYYY-MM-DD). Without it every weekday counts the same. */
  endDay?: string;
  /** Days the store has stocked the item, when fewer than the series holds: the days before are not "no sales". */
  history?: number;
  /** Days at the end of the series when the shelf was empty: left out, as nothing could sell. */
  outDays?: number;
};

export type Forecast = {
  /** Units on an ordinary day. */
  perDay: number;
  perWeek: number;
  /** Units expected to sell before an order placed today arrives. */
  leadDemand: number;
  /** Buffer against days that sell above the forecast during the lead time (z × σ × √lead). */
  safetyStock: number;
  /** Days of sales the forecast rests on. */
  days: number;
  /** Units expected over the next `n` days, starting today, each weekday at its own share. */
  demand: (n: number) => number;
};

const weekday = (endDay: string, offset: number) => new Date(Date.parse(`${endDay}T00:00:00Z`) + offset * DAY).getUTCDay();

export function forecast(daily: number[], opts: ForecastOpts = {}): Forecast {
  const lead = Math.max(1, opts.leadDays ?? 3);
  const end = daily.length - Math.max(0, Math.min(opts.outDays ?? 0, daily.length));
  const start = Math.max(0, end - Math.min(FORECAST_WINDOW, Math.max(0, opts.history ?? daily.length)));
  // Each kept day with how long ago it was (0 = the last day of the series) and its weekday.
  const kept = daily.slice(start, end).map((units, i) => {
    const ago = daily.length - 1 - (start + i);
    return { units, ago, wd: opts.endDay ? weekday(opts.endDay, -ago) : 0 };
  });
  const n = kept.length;
  const mean = n ? kept.reduce((s, d) => s + d.units, 0) / n : 0;
  if (!n || mean <= 0) return { perDay: 0, perWeek: 0, leadDemand: 0, safetyStock: 0, days: n, demand: () => 0 };

  // Weekday shares: only with three weeks to read them from; each pulled towards 1 by how few samples it has, then
  // scaled so a whole week still adds up to seven ordinary days.
  const share = new Array<number>(7).fill(1);
  if (opts.endDay && n >= 21) {
    for (let wd = 0; wd < 7; wd++) {
      const of = kept.filter((d) => d.wd === wd);
      if (of.length) share[wd] = 1 + (of.reduce((s, d) => s + d.units, 0) / of.length / mean - 1) * (of.length / (of.length + 1));
    }
    const scale = 7 / share.reduce((s, v) => s + v, 0);
    for (let wd = 0; wd < 7; wd++) share[wd] = Math.max(0.2, share[wd] * scale);
  }

  // The level of an ordinary day: recent days weigh more.
  const newest = kept[n - 1].ago;
  const w = kept.map((d) => 0.5 ** ((d.ago - newest) / HALF_LIFE));
  const sumW = w.reduce((s, v) => s + v, 0);
  const raw = kept.reduce((s, d, i) => s + (w[i] * d.units) / share[d.wd], 0) / sumW;
  const perDay = raw * Math.min(1, (n + 7) / (FULL_HISTORY + 7));
  const sd = Math.sqrt(kept.reduce((s, d, i) => s + w[i] * (d.units - raw * share[d.wd]) ** 2, 0) / sumW);

  const demand = (days: number) => {
    let sum = 0;
    for (let k = 1; k <= days; k++) sum += perDay * (opts.endDay ? share[weekday(opts.endDay, k)] : 1);
    return sum;
  };
  return { perDay, perWeek: perDay * 7, leadDemand: demand(lead), safetyStock: Math.ceil((opts.serviceZ ?? 1.65) * sd * Math.sqrt(lead)), days: n, demand };
}

export type ForecastInput = ForecastOpts & {
  available: number;
  onOrder: number;
  reorderPoint: number;
  parLevel: number;
  /** Daily units sold, oldest first (the last FORECAST_WINDOW entries are used). */
  daily: number[];
  coverDays?: number;
  packSize?: number;
};

/**
 * Suggested order quantity from the forecast: reorder once the stock position (on hand + on order) can't cover the
 * lead time plus safety stock (or falls to the reorder point), and top up to lead + cover days of forecast sales plus
 * safety stock (never below par). Whole packs.
 */
export function forecastQty(i: ForecastInput) {
  const lead = i.leadDays ?? 3;
  const cover = i.coverDays ?? 14;
  const f = forecast(i.daily, { ...i, leadDays: lead });
  const position = i.available + i.onOrder;
  const trigger = Math.max(i.reorderPoint, Math.ceil(f.leadDemand) + f.safetyStock);
  if (position > trigger) return 0;
  const target = Math.max(i.parLevel, Math.ceil(f.demand(lead + cover)) + f.safetyStock);
  const need = Math.max(0, target - position);
  const pack = Math.max(1, i.packSize ?? 1);
  return Math.ceil(need / pack) * pack;
}

/** How many days at the end of the series sold nothing: the days an empty shelf has stood empty, at most three weeks. */
export function emptyShelfDays(daily: number[], available: number) {
  if (available > 0) return 0;
  let n = 0;
  while (n < 21 && n < daily.length && daily[daily.length - 1 - n] === 0) n++;
  return n;
}

/**
 * Turns rollup rows (one per day with sales) into a dense daily series for the `days` days ending on `endDay`
 * (YYYY-MM-DD), zero for days without sales, oldest first.
 */
export function dailySeries(rows: { date: string; units: number }[], days: number, endDay: string) {
  const end = Date.parse(`${endDay}T00:00:00Z`);
  const out = new Array<number>(days).fill(0);
  for (const r of rows) {
    const i = days - 1 - Math.round((end - Date.parse(`${r.date}T00:00:00Z`)) / DAY);
    if (i >= 0 && i < days) out[i] += r.units;
  }
  return out;
}
