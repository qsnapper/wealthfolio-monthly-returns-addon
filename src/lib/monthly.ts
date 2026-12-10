/**
 * monthly.ts  ·  Turns Wealthfolio's daily valuations into one row per month.
 * ===========================================================================
 *
 * Everything is in the base currency. For each month we keep:
 *  - open / close: value at the previous month end and at this month end,
 *  - netFlow: deposits minus withdrawals during the month,
 *  - gainFlow: the deposits the gain is measured against, made between the
 *    previous month's last valued day and this month's. Usually netFlow, but
 *    a deposit on a day Wealthfolio couldn't value counts in the month whose
 *    value first includes it,
 *  - untracked: value that appeared with no recorded deposit (for example a
 *    holdings-only account starting from nothing). It is kept out of the gain
 *    instead of being counted as one,
 *  - gain: gain or loss from investing (close - open - gainFlow - untracked):
 *    price changes, dividends, interest, fees and currency moves,
 *  - twr: time-weighted return, chained day by day, so the timing of
 *    deposits doesn't move it.
 *
 * The daily return follows Wealthfolio's own (portfolio-engine measure.rs), so
 * the numbers can be compared with its performance page:
 *
 *     (value + outflow - previous - inflow) / (previous + inflow)
 *
 * Deposits count at the start of the day, withdrawals at the end. A day
 * Wealthfolio can't vouch for (holdings it couldn't price, a deposit of
 * unknown size, a negative value) is left out of the return, never guessed,
 * and the month says how many days were left out.
 *
 * Wealthfolio carries a price forward when it has no newer one and still
 * calls the value complete. A month that ends on such a value, or starts
 * from one, has no gain or return: its movement belongs to the months the
 * missing prices would have covered.
 */
import type { AccountValuation } from "@wealthfolio/addon-sdk";

/** Below this base a daily return means nothing (an empty or dust account). */
const MIN_RETURN_BASE = 1;

/**
 * Investments whose value hasn't moved for more than this many weekdays have
 * an out-of-date price. Long enough for market holidays (Easter, Christmas),
 * short enough to catch a month priced once.
 */
const STALE_WEEKDAYS = 5;

/** Flow sources Wealthfolio itself treats as unusable for returns. */
const UNKNOWN_FLOW_SOURCES: ReadonlySet<string> = new Set([
  "UNKNOWN",
  "UNKNOWN_BOUNDARY_TRANSFER",
  "UNPRICED_HOLDINGS_TRANSITION",
]);

export interface DayPoint {
  date: string; // YYYY-MM-DD
  /** null when Wealthfolio couldn't value the day. */
  value: number | null;
  inflow: number;
  outflow: number;
  /** false when Wealthfolio doesn't know how much moved in or out that day. */
  flowKnown: boolean;
  /** Value of the investments, without cash; null when not reported. */
  investment: number | null;
}

export interface MonthRow {
  month: string; // YYYY-MM
  year: number;
  monthIndex: number; // 0..11
  /** Date of the last day with a value; null when the month has none. */
  lastDate: string | null;
  open: number | null; // null for the very first month
  close: number | null; // null when no day in the month could be valued
  /** Net deposits in the calendar month. */
  netFlow: number;
  /**
   * Net deposits the gain is measured against: those since the previous
   * month's last valued day, up to this month's. Differs from netFlow only
   * when a deposit fell on a day Wealthfolio couldn't value.
   */
  gainFlow: number;
  untracked: number;
  /** null when the month has no value or a deposit the gain spans is of unknown size. */
  gain: number | null;
  twr: number | null; // null when no day could be measured or a day was left out
  /** Days left out of the return because Wealthfolio couldn't vouch for them. */
  excludedDays: number;
  /** A deposit or withdrawal of unknown size happened this month. */
  flowUnknown: boolean;
  /** A deposit or withdrawal of unknown size falls in the stretch the gain covers. */
  gainFlowUnknown: boolean;
  /**
   * The month-end value uses prices Wealthfolio last updated on this date,
   * more than a week before; null when they're current.
   */
  staleSince: string | null;
  /** The same for the value the month starts from (the previous month end). */
  openStaleSince: string | null;
  partial: boolean; // the current, unfinished month
}

export function toDayPoints(valuations: AccountValuation[]): DayPoint[] {
  return [...valuations]
    .sort((a, b) => a.valuationDate.localeCompare(b.valuationDate))
    .map((v) => {
      const value = v.totalValueBase;
      const valued = v.valueStatus !== "unavailable" && typeof value === "number" && Number.isFinite(value);
      return {
        date: v.valuationDate.slice(0, 10),
        value: valued ? value : null,
        inflow: finite(v.externalInflowBase),
        outflow: finite(v.externalOutflowBase),
        flowKnown: !UNKNOWN_FLOW_SOURCES.has(v.externalFlowSource),
        investment: valued ? finiteOrNull(v.investmentMarketValueBase) : null,
      };
    });
}

export function monthlyRows(points: DayPoint[], today = new Date()): MonthRow[] {
  const thisMonth = isoMonth(today);
  const rows: MonthRow[] = [];
  let prevValue = 0; // last known value; 0 before the first one
  let prevClose: number | null = null;
  let prevStaleSince: string | null = null;
  // Last day the investments' value moved: a new price or a trade.
  let lastPriceChange: string | null = null;
  let prevInvestment: number | null = null;
  let afterGap = false; // the previous day couldn't be valued
  let chainStarted = false;
  let current: MonthRow | null = null;
  let growth = 1;
  let measured = false;
  // Flows since the last valued day. They join the next valued day, even in a
  // later month, because that is the first value that can include them.
  let pendingIn = 0;
  let pendingOut = 0;
  let pendingUnknown = false;

  const finish = () => {
    if (!current) return;
    if (current.lastDate && lastPriceChange && weekdaysBetween(lastPriceChange, current.lastDate) > STALE_WEEKDAYS) {
      current.staleSince = lastPriceChange;
    }
    const oldPrices = priceGap(current);
    current.gain =
      current.gainFlowUnknown || current.close == null || oldPrices
        ? null
        : current.close - (current.open ?? 0) - current.gainFlow - current.untracked;
    current.twr = current.excludedDays > 0 || !measured || oldPrices ? null : growth - 1;
    rows.push(current);
    if (current.close != null) {
      prevClose = current.close;
      prevStaleSince = current.staleSince;
    }
  };

  for (const p of points) {
    const month = p.date.slice(0, 7);
    if (!current || current.month !== month) {
      finish();
      current = {
        month,
        year: Number(month.slice(0, 4)),
        monthIndex: Number(month.slice(5, 7)) - 1,
        lastDate: null,
        open: prevClose,
        close: null,
        netFlow: 0,
        gainFlow: 0,
        untracked: 0,
        gain: null,
        twr: null,
        excludedDays: 0,
        flowUnknown: false,
        gainFlowUnknown: false,
        staleSince: null,
        openStaleSince: prevStaleSince,
        partial: month === thisMonth,
      };
      growth = 1;
      measured = false;
    }

    current.netFlow += p.inflow - p.outflow;
    if (!p.flowKnown) current.flowUnknown = true;
    pendingIn += p.inflow;
    pendingOut += p.outflow;
    if (!p.flowKnown) pendingUnknown = true;

    if (p.value == null) {
      // No value: leave the day out and don't trust the step after it either.
      current.excludedDays += 1;
      afterGap = true;
      continue;
    }

    // Everything that moved since the last valued day, today included.
    const inflow = pendingIn;
    const outflow = pendingOut;
    const flowKnown = !pendingUnknown;
    current.gainFlow += inflow - outflow;
    if (!flowKnown) current.gainFlowUnknown = true;
    pendingIn = 0;
    pendingOut = 0;
    pendingUnknown = false;

    const value = p.value;
    const denominator = prevValue + inflow;
    const change = value + outflow - prevValue - inflow;

    if (!flowKnown) {
      current.excludedDays += 1;
    } else if (value < 0 || prevValue < 0) {
      // A negative value before the chain starts is skipped; afterwards it's left out.
      if (chainStarted) current.excludedDays += 1;
    } else if (denominator < MIN_RETURN_BASE) {
      // Nothing to measure against: value appearing here wasn't deposited,
      // whether or not days Wealthfolio couldn't value came before it.
      current.untracked += change;
    } else if (afterGap) {
      // The step out of a gap spans days with no value, so it isn't a daily return.
      current.excludedDays += 1;
    } else {
      const step = change / denominator;
      if (Number.isFinite(step)) {
        growth *= 1 + step;
        measured = true;
        chainStarted = true;
      } else {
        current.excludedDays += 1;
      }
    }

    // Nothing invested, or no figure for it, means no price to go out of date.
    const investment = p.investment;
    if (investment == null || investment <= 0 || prevInvestment == null || Math.abs(investment - prevInvestment) > 0.005) {
      lastPriceChange = p.date;
    }
    prevInvestment = investment;

    afterGap = false;
    current.close = value;
    current.lastDate = p.date;
    prevValue = value;
  }
  finish();
  return rows;
}

/** Rows grouped by year, newest year first; each year has 12 slots (null = no data). */
export function byYear(rows: MonthRow[]): { year: number; months: (MonthRow | null)[] }[] {
  const years = new Map<number, (MonthRow | null)[]>();
  for (const r of rows) {
    if (!years.has(r.year)) years.set(r.year, Array(12).fill(null));
    years.get(r.year)![r.monthIndex] = r;
  }
  return [...years.entries()]
    .sort(([a], [b]) => b - a)
    .map(([year, months]) => ({ year, months }));
}

/**
 * The year's time-weighted return: its months chained. Months with nothing to
 * measure (before the first deposit) are skipped; a month with days left out
 * makes the whole year unknown, as it does in Wealthfolio.
 */
export function yearReturn(rows: MonthRow[]): number | null {
  if (rows.some((r) => r.excludedDays > 0 || priceGap(r))) return null;
  const xs = rows.map((r) => r.twr).filter((r): r is number => r != null);
  return xs.length ? xs.reduce((acc, r) => acc * (1 + r), 1) - 1 : null;
}

/** The year's gain or loss: its months added up, unknown if any month's is. */
export function yearGain(rows: MonthRow[]): number | null {
  if (!rows.length || rows.some((r) => r.gain == null)) return null;
  return rows.reduce((a, r) => a + (r.gain ?? 0), 0);
}

/**
 * The month's net deposits: money and securities moved in from outside,
 * minus what was moved out. Unknown when Wealthfolio doesn't know a size.
 * Value added without a recorded deposit isn't a deposit, so it isn't here.
 */
export function monthDeposits(row: MonthRow): number | null {
  return row.flowUnknown ? null : row.netFlow;
}

/** The year's net deposits: its months added up, unknown if any month's is. */
export function yearDeposits(rows: MonthRow[]): number | null {
  if (!rows.length || rows.some((r) => r.flowUnknown)) return null;
  return rows.reduce((a, r) => a + r.netFlow, 0);
}

/** The last month-end value of the year that Wealthfolio could value. */
export function yearEnd(rows: MonthRow[]): number | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const close = rows[i].close;
    if (close != null) return close;
  }
  return null;
}

/**
 * The month's gain counts a different set of deposits than its calendar month
 * holds, because some fell on days Wealthfolio couldn't value.
 */
export function flowsShifted(row: MonthRow): boolean {
  return !row.flowUnknown && !row.gainFlowUnknown && Math.abs(row.gainFlow - row.netFlow) > 0.005;
}

/** The month starts or ends on a value whose prices are out of date. */
export function priceGap(row: MonthRow): boolean {
  return row.staleSince != null || row.openStaleSince != null;
}

/** Months whose numbers are incomplete or need a word of explanation in the UI. */
export function hasGaps(row: MonthRow): boolean {
  return row.excludedDays > 0 || row.flowUnknown || row.gainFlowUnknown || flowsShifted(row) || priceGap(row);
}

/**
 * The best and worst value in a table, to highlight. Nothing when there are
 * too few values to compare, or when they're all the same, since then no
 * month stands out.
 */
export function extremes(values: number[]): { best: number; worst: number } | null {
  if (values.length <= 2) return null;
  const best = Math.max(...values);
  const worst = Math.min(...values);
  return best - worst > 1e-9 ? { best, worst } : null;
}

export function change(close: number | null, open: number | null): number | null {
  return close != null && open != null && open > 0 ? close / open - 1 : null;
}

function finite(n: number | null | undefined): number {
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
}

function finiteOrNull(n: number | null | undefined): number | null {
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** Weekdays after `from`, up to and including `to` (YYYY-MM-DD). */
export function weekdaysBetween(from: string, to: string): number {
  const day = 86_400_000;
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  let count = 0;
  for (let t = start + day; t <= end; t += day) {
    const dow = new Date(t).getUTCDay();
    if (dow !== 0 && dow !== 6) count++;
  }
  return count;
}

function isoMonth(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
