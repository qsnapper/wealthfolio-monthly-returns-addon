import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { AccountValuation } from "@wealthfolio/addon-sdk";
import {
  byYear,
  extremes,
  flowsShifted,
  hasGaps,
  monthDeposits,
  priceGap,
  weekdaysBetween,
  monthlyRows,
  toDayPoints,
  yearDeposits,
  yearEnd,
  yearGain,
  yearReturn,
  type MonthRow,
} from "./monthly.ts";

// Run with `pnpm test`. Node runs this TypeScript file directly.

const TODAY = new Date(2030, 0, 1); // keeps every test month finished

interface Day {
  /** Value of the investments, without cash; leave out for "not reported". */
  inv?: number;
  in?: number;
  out?: number;
  status?: AccountValuation["valueStatus"];
  source?: AccountValuation["externalFlowSource"];
}

/** A daily valuation as Wealthfolio reports it, with only the fields we read. */
function day(date: string, value: number | undefined, d: Day = {}): AccountValuation {
  return {
    valuationDate: date,
    totalValueBase: value,
    externalInflowBase: d.in ?? 0,
    externalOutflowBase: d.out ?? 0,
    externalFlowSource: d.source ?? (d.in || d.out ? "CASH_AMOUNT" : "NO_FLOW"),
    valueStatus: d.status ?? "complete",
    investmentMarketValueBase: d.inv,
  } as unknown as AccountValuation;
}

/** One valuation per calendar day from `from` to `to`, all invested, as Wealthfolio reports them. */
function daily(from: string, to: string, valueOn: (date: string) => number, extra: (date: string) => Day = () => ({})) {
  const out: AccountValuation[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    const v = valueOn(date);
    out.push(day(date, v, { inv: v, ...extra(date) }));
  }
  return out;
}

function months(days: AccountValuation[]): Record<string, MonthRow> {
  return Object.fromEntries(monthlyRows(toDayPoints(days), TODAY).map((r) => [r.month, r]));
}

function close(actual: number | null, expected: number) {
  assert.ok(actual != null, `expected ${expected}, got null`);
  assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${expected}, got ${actual}`);
}

describe("time-weighted return", () => {
  test("measures price changes", () => {
    const m = months([day("2025-01-01", 100, { in: 100 }), day("2025-01-31", 110)]);
    close(m["2025-01"].twr, 0.1);
    close(m["2025-01"].gain, 10);
  });

  test("a deposit doesn't move it", () => {
    const m = months([day("2025-01-01", 100, { in: 100 }), day("2025-01-15", 200, { in: 100 }), day("2025-01-31", 220)]);
    close(m["2025-01"].twr, 0.1);
    close(m["2025-01"].netFlow, 200);
    close(m["2025-01"].gain, 20);
  });

  test("deposits count at the start of the day and withdrawals at the end, as in Wealthfolio", () => {
    const m = months([
      day("2025-01-01", 100, { in: 100 }),
      day("2025-01-02", 210, { in: 100 }), // (210 - 100 - 100) / (100 + 100) = +5 %
      day("2025-01-03", 160, { out: 50 }), // (160 + 50 - 210) / 210 = 0 %
    ]);
    close(m["2025-01"].twr, 0.05);
  });

  test("chains months into a year", () => {
    const rows = monthlyRows(
      toDayPoints([day("2025-01-01", 100, { in: 100 }), day("2025-01-31", 110), day("2025-02-28", 121)]),
      TODAY,
    );
    close(yearReturn(rows), 0.21);
    close(yearGain(rows), 21);
  });
});

describe("days Wealthfolio can't vouch for", () => {
  test("an unvalued day is left out, not read as a -100 % crash", () => {
    const m = months([
      day("2025-01-01", 100, { in: 100 }),
      day("2025-01-31", 100),
      day("2025-02-10", 0, { status: "unavailable" }),
      day("2025-02-11", 100),
      day("2025-02-28", 110),
    ]);
    const feb = m["2025-02"];
    assert.equal(feb.twr, null);
    assert.equal(feb.excludedDays, 2); // the gap and the step out of it
    close(feb.gain, 10); // start and end are known, so the gain still is
    assert.equal(feb.untracked, 0);
    close(feb.close, 110);
  });

  test("a missing value is never treated as zero", () => {
    const m = months([day("2025-01-01", 100, { in: 100 }), day("2025-01-15", undefined), day("2025-01-31", 110)]);
    assert.equal(m["2025-01"].twr, null);
    assert.equal(m["2025-01"].excludedDays, 2);
    close(m["2025-01"].gain, 10);
  });

  test("a month with a day left out makes the year unknown", () => {
    const rows = monthlyRows(
      toDayPoints([
        day("2025-01-01", 100, { in: 100 }),
        day("2025-01-31", 110),
        day("2025-02-10", 0, { status: "unavailable" }),
        day("2025-02-28", 121),
      ]),
      TODAY,
    );
    assert.equal(yearReturn(rows), null);
  });

  test("holdings arriving with no known deposit size are left out, gain included", () => {
    const m = months([
      day("2025-01-01", 100, { in: 100 }),
      day("2025-01-31", 100),
      day("2025-02-10", 1100, { source: "UNPRICED_HOLDINGS_TRANSITION" }),
      day("2025-02-28", 1100),
    ]);
    const feb = m["2025-02"];
    assert.equal(feb.twr, null);
    assert.equal(feb.gain, null);
    assert.equal(feb.flowUnknown, true);
    const rows = Object.values(m);
    assert.equal(yearReturn(rows), null);
    assert.equal(yearGain(rows), null);
  });

  test("a negative value is left out once returns have started", () => {
    const m = months([day("2025-01-01", 100, { in: 100 }), day("2025-01-15", -5), day("2025-01-31", 100)]);
    assert.equal(m["2025-01"].twr, null);
    assert.ok(m["2025-01"].excludedDays > 0);
  });
});

describe("value with no recorded deposit", () => {
  test("is kept out of the gain and the return", () => {
    const m = months([day("2025-01-01", 500), day("2025-01-31", 550)]);
    const jan = m["2025-01"];
    close(jan.untracked, 500);
    close(jan.gain, 50);
    close(jan.twr, 0.1);
    assert.equal(jan.excludedDays, 0);
  });

  test("an account emptied and refilled without a deposit isn't a gain", () => {
    const m = months([
      day("2025-01-01", 100, { in: 100 }),
      day("2025-01-10", 0, { out: 100 }),
      day("2025-01-20", 300),
      day("2025-01-31", 300),
    ]);
    const jan = m["2025-01"];
    close(jan.untracked, 300);
    close(jan.gain, 0);
    close(jan.twr, 0);
  });
});

describe("months and years", () => {
  test("a month with no valued day has no close, and the next month opens from the last known one", () => {
    const m = months([
      day("2025-01-01", 100, { in: 100 }),
      day("2025-01-31", 100),
      day("2025-02-15", 0, { status: "unavailable" }),
      day("2025-03-31", 120),
    ]);
    assert.equal(m["2025-02"].close, null);
    assert.equal(m["2025-02"].lastDate, null);
    assert.equal(m["2025-02"].gain, null);
    close(m["2025-03"].open, 100);
  });

  test("the year end is the last month that has a value", () => {
    const rows = monthlyRows(
      toDayPoints([day("2025-11-30", 100, { in: 100 }), day("2025-12-15", 0, { status: "unavailable" })]),
      TODAY,
    );
    close(yearEnd(rows), 100);
  });

  test("months before the first deposit don't stop the year's return", () => {
    const rows = monthlyRows(
      toDayPoints([day("2025-01-15", 0), day("2025-02-01", 100, { in: 100 }), day("2025-02-28", 110)]),
      TODAY,
    );
    assert.equal(rows[0].twr, null);
    close(yearReturn(rows), 0.1);
  });

  test("the current month is marked as partial", () => {
    const rows = monthlyRows(toDayPoints([day("2025-01-01", 100, { in: 100 }), day("2025-02-03", 100)]), new Date(2025, 1, 10));
    assert.deepEqual(
      rows.map((r) => r.partial),
      [false, true],
    );
  });

  test("groups by year, newest first, January to December", () => {
    const years = byYear(
      monthlyRows(toDayPoints([day("2024-12-31", 100, { in: 100 }), day("2025-03-31", 100)]), TODAY),
    );
    assert.deepEqual(
      years.map((y) => y.year),
      [2025, 2024],
    );
    assert.equal(years[0].months[2]?.month, "2025-03");
    assert.equal(years[1].months[11]?.month, "2024-12");
  });
});

describe("net deposits", () => {
  test("are deposits minus withdrawals, per month and per year", () => {
    const m = months([
      day("2025-01-01", 100, { in: 100 }),
      day("2025-01-15", 150, { in: 50 }),
      day("2025-02-10", 120, { out: 30 }),
    ]);
    close(monthDeposits(m["2025-01"]), 150);
    close(monthDeposits(m["2025-02"]), -30);
    close(yearDeposits(Object.values(m)), 120);
  });

  test("leave out value added without a deposit", () => {
    const m = months([day("2025-01-01", 500), day("2025-01-31", 550, { in: 20 })]);
    close(m["2025-01"].untracked, 500);
    close(monthDeposits(m["2025-01"]), 20);
  });

  test("are unknown when Wealthfolio doesn't know a size, and so is the year", () => {
    const m = months([
      day("2025-01-01", 100, { in: 100 }),
      day("2025-02-10", 1100, { source: "UNKNOWN_BOUNDARY_TRANSFER" }),
    ]);
    close(monthDeposits(m["2025-01"]), 100);
    assert.equal(monthDeposits(m["2025-02"]), null);
    assert.equal(yearDeposits(Object.values(m)), null);
  });
});

describe("deposits on days Wealthfolio couldn't value", () => {
  test("a deposit after the month's last valued day counts in the next month's gain", () => {
    const m = months([
      day("2025-01-01", 100, { in: 100 }),
      day("2025-01-30", 100),
      day("2025-01-31", 0, { in: 500, status: "unavailable" }),
      day("2025-02-01", 600),
      day("2025-02-28", 600),
    ]);
    const jan = m["2025-01"];
    const feb = m["2025-02"];
    close(jan.gain, 0); // not -500
    close(feb.gain, 0); // not +500
    close(jan.gainFlow, 100);
    close(feb.gainFlow, 500);
    // The Deposits view still shows the deposit in the month it was made.
    close(monthDeposits(jan), 600);
    close(monthDeposits(feb), 0);
    assert.ok(flowsShifted(jan) && flowsShifted(feb));
    assert.ok(hasGaps(jan) && hasGaps(feb));
    close(yearGain(Object.values(m)), 0);
  });

  test("a deposit in a month with no valued day counts in the next valued month", () => {
    const m = months([
      day("2025-01-01", 100, { in: 100 }),
      day("2025-01-31", 100),
      day("2025-02-15", 0, { in: 500, status: "unavailable" }),
      day("2025-03-31", 620),
    ]);
    assert.equal(m["2025-02"].gain, null);
    close(m["2025-02"].netFlow, 500);
    close(m["2025-03"].open, 100);
    close(m["2025-03"].gainFlow, 500);
    close(m["2025-03"].gain, 20); // not 520
  });

  test("a deposit of unknown size on an unvalued day leaves the next valued month's gain unknown", () => {
    const m = months([
      day("2025-01-01", 100, { in: 100 }),
      day("2025-01-31", 100),
      day("2025-02-15", 0, { source: "UNKNOWN", status: "unavailable" }),
      day("2025-03-31", 900),
    ]);
    assert.equal(m["2025-02"].flowUnknown, true);
    assert.equal(m["2025-03"].flowUnknown, false);
    assert.equal(m["2025-03"].gainFlowUnknown, true);
    assert.equal(m["2025-03"].gain, null);
    assert.equal(m["2025-03"].twr, null);
    assert.ok(hasGaps(m["2025-03"]));
  });

  test("a deposit of unknown size after the last valued day leaves that month's gain known", () => {
    const m = months([
      day("2025-01-01", 100, { in: 100 }),
      day("2025-01-30", 110),
      day("2025-01-31", 0, { source: "UNKNOWN", status: "unavailable" }),
      day("2025-02-28", 900),
    ]);
    close(m["2025-01"].gain, 10);
    assert.equal(monthDeposits(m["2025-01"]), null); // but its deposits aren't
    assert.equal(m["2025-02"].gain, null);
  });

  test("a deposit on New Year's Eve with no value counts in the new year's gain", () => {
    const rows = monthlyRows(
      toDayPoints([
        day("2024-12-01", 100, { in: 100 }),
        day("2024-12-30", 110),
        day("2024-12-31", 0, { in: 1000, status: "unavailable" }),
        day("2025-01-31", 1120),
      ]),
      TODAY,
    );
    const [y2025, y2024] = byYear(rows).map((y) => y.months.filter((r): r is MonthRow => r != null));
    close(yearGain(y2024), 10);
    close(yearGain(y2025), 10);
    close(yearDeposits(y2024), 1100);
  });

  test("value appearing after a gap with no deposit is untracked, not gain", () => {
    const m = months([
      day("2025-01-01", 0),
      day("2025-01-02", 0, { status: "unavailable" }),
      day("2025-01-03", 500),
      day("2025-01-31", 550),
    ]);
    const jan = m["2025-01"];
    close(jan.untracked, 500);
    close(jan.gain, 50); // not 550
  });

  test("a deposit on the unvalued day before the first value isn't untracked", () => {
    const m = months([
      day("2025-01-01", 0),
      day("2025-01-02", 0, { in: 500, status: "unavailable" }),
      day("2025-01-03", 500),
      day("2025-01-31", 550),
    ]);
    const jan = m["2025-01"];
    close(jan.untracked, 0);
    close(jan.gain, 50);
    assert.equal(flowsShifted(jan), false); // all in the same month
  });
});

describe("best and worst month", () => {
  test("are the highest and lowest value", () => {
    assert.deepEqual(extremes([0.01, -0.02, 0.03]), { best: 0.03, worst: -0.02 });
  });

  test("aren't marked when every month is the same", () => {
    assert.equal(extremes([0, 0, 0, 0]), null);
  });

  test("aren't marked with too few months to compare", () => {
    assert.equal(extremes([0.01, 0.02]), null);
  });
});

describe("prices Wealthfolio didn't update", () => {
  /** A value that moves every day. */
  const moving = (date: string) => 1000 + (Date.parse(date) - Date.parse("2019-01-01")) / 86_400_000;

  // A fund priced once a month, on the 5th: in between, Wealthfolio carries
  // the last price forward and still calls the value complete.
  const monthly = (date: string) => {
    const [y, m, d] = date.split("-").map(Number);
    const months = (y - 2025) * 12 + m - 1 - (d < 5 ? 1 : 0);
    return 1000 + 10 * months;
  };

  test("a month that ends on a price from weeks before has no gain or return", () => {
    const m = months(daily("2025-01-01", "2025-04-30", monthly, (d) => (d === "2025-01-01" ? { in: 990 } : {})));
    for (const month of ["2025-01", "2025-02", "2025-03", "2025-04"]) {
      assert.equal(m[month].gain, null, month);
      assert.equal(m[month].twr, null, month);
      assert.ok(priceGap(m[month]) && hasGaps(m[month]), month);
    }
    assert.equal(m["2025-02"].staleSince, "2025-02-05");
    assert.equal(m["2025-03"].openStaleSince, "2025-02-05");
    // The values themselves are still Wealthfolio's.
    close(m["2025-02"].close, 1010);
  });

  test("the month after a stretch with no prices has no gain either", () => {
    // Prices stop on 7 October and start again on 4 March, as in a real history.
    const value = (d: string) => (d < "2019-10-07" || d >= "2020-03-04" ? moving(d) : moving("2019-10-07"));
    const m = months(daily("2019-09-01", "2020-03-31", value, (d) => (d === "2019-09-01" ? { in: 1000 } : {})));
    assert.equal(m["2019-09"].staleSince, null);
    assert.notEqual(m["2019-09"].gain, null);
    for (const month of ["2019-10", "2019-11", "2019-12", "2020-01", "2020-02"]) {
      assert.equal(m[month].staleSince, "2019-10-07", month);
      assert.equal(m[month].gain, null, month); // not 0 €
    }
    assert.equal(m["2020-03"].staleSince, null);
    assert.equal(m["2020-03"].openStaleSince, "2019-10-07");
    assert.equal(m["2020-03"].gain, null); // not the whole five months' move
    const rows = Object.values(m).filter((r) => r.year === 2020);
    assert.equal(yearReturn(rows), null);
    assert.equal(yearGain(rows), null);
  });

  test("a few days without a new price, like a market holiday, are fine", () => {
    // Christmas: unchanged on the 24th, 25th, 26th and 31st.
    const flat = new Set(["2025-12-24", "2025-12-25", "2025-12-26", "2025-12-31"]);
    let v = 1000;
    const m = months(
      daily("2025-12-01", "2026-01-31", (d) => (flat.has(d) || [0, 6].includes(new Date(d).getUTCDay()) ? v : (v += 1)), (d) =>
        d === "2025-12-01" ? { in: 1001 } : {},
      ),
    );
    assert.equal(m["2025-12"].staleSince, null);
    assert.equal(m["2026-01"].openStaleSince, null);
    assert.notEqual(m["2026-01"].gain, null);
  });

  test("a gap in the middle of a month, with a fresh price at the end, is fine", () => {
    const value = (d: string) => (d >= "2025-03-03" && d < "2025-03-17" ? moving("2025-03-03") : moving(d));
    const m = months(daily("2025-02-01", "2025-03-31", value, (d) => (d === "2025-02-01" ? { in: 1000 } : {})));
    assert.equal(m["2025-03"].staleSince, null);
    assert.notEqual(m["2025-03"].gain, null);
  });

  test("cash, or a value with no investments figure, is never out of date", () => {
    const cash = months(daily("2025-01-01", "2025-03-31", () => 500, () => ({ inv: 0 })));
    assert.equal(cash["2025-02"].staleSince, null);
    close(cash["2025-02"].gain, 0);
    const unknown = months([day("2025-01-01", 100, { in: 100 }), day("2025-02-28", 100), day("2025-03-31", 100)]);
    assert.equal(unknown["2025-03"].staleSince, null);
  });

  test("counts weekdays, not calendar days", () => {
    assert.equal(weekdaysBetween("2025-02-07", "2025-02-10"), 1); // Friday to Monday
    assert.equal(weekdaysBetween("2025-02-05", "2025-02-28"), 17);
    assert.equal(weekdaysBetween("2025-02-28", "2025-02-28"), 0);
  });
});
