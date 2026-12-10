import { useAmountFormatting, useDateFormatting, useNumberFormatting } from "@wealthfolio/ui";
import { useMemo } from "react";
import { shortAmountFormatter } from "../lib/format";
import { flowsShifted, hasGaps, monthDeposits, type MonthRow } from "../lib/monthly";

const HIDDEN = "••••";

/** Number formatting that follows the user's region and privacy mode. */
export function useFormatters(currency: string, isHidden: boolean) {
  const amounts = useAmountFormatting();
  const { formatPercent } = useNumberFormatting();
  const { formatAmount, formatCurrencySymbol } = amounts;
  const short = useMemo(() => shortAmountFormatter(amounts, currency), [amounts, currency]);
  return {
    symbol: formatCurrencySymbol(currency),
    short: (v: number) => (isHidden ? HIDDEN : short(v)),
    signedShort: (v: number) => (isHidden ? HIDDEN : short(v, true)),
    amount: (v: number) => (isHidden ? HIDDEN : formatAmount(v, currency)),
    percent: (v: number) => formatPercent(v, { digits: 1, signDisplay: "exceptZero" }),
  };
}

const MONTH_NAME = new Intl.DateTimeFormat("en", { month: "long", year: "numeric" });

/** What happened in one month, shown when hovering a cell. */
export function MonthDetails({ row, currency, isHidden }: { row: MonthRow; currency: string; isHidden: boolean }) {
  const f = useFormatters(currency, isHidden);
  const { formatCalendarDate } = useDateFormatting();
  const title = MONTH_NAME.format(new Date(row.year, row.monthIndex, 1));
  const deposits = monthDeposits(row);
  const lines: [string, string][] = [
    ["Start", row.open == null ? "–" : f.amount(row.open)],
    ["End", row.close == null ? "–" : f.amount(row.close)],
    ["Net deposits", deposits == null ? "–" : f.amount(deposits)],
  ];
  if (Math.abs(row.untracked) > 0.005) lines.push(["Added without a deposit", f.amount(row.untracked)]);
  lines.push(["Gain or loss", row.gain == null ? "–" : f.amount(row.gain)]);
  lines.push(["Time-weighted return", row.twr == null ? "–" : f.percent(row.twr)]);

  // Tooltips sit on an inverted surface, so secondary text is a shade of the
  // tooltip's own text colour, as in Wealthfolio's tooltips.
  return (
    <div className="min-w-48 space-y-1 text-xs">
      <div className="font-medium">
        {title}
        {row.partial && <span className="text-background/70 font-normal"> · so far</span>}
      </div>
      {lines.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4">
          <span className="text-background/70">{label}</span>
          <span className="tabular-nums">{value}</span>
        </div>
      ))}
      {hasGaps(row) && (
        <div className="text-background/70 pt-1">
          {gapNote(row, (d) => formatCalendarDate(d, { dateStyle: "medium" }))}
        </div>
      )}
      {row.lastDate && (
        <div className="text-background/70 pt-1">
          End value from {formatCalendarDate(row.lastDate, { dateStyle: "medium" })}
        </div>
      )}
    </div>
  );
}

/** Why a month's numbers are missing or don't add up, in plain words. */
function gapNote(row: MonthRow, date: (isoDate: string) => string): string {
  const parts: string[] = [];
  if (row.staleSince) {
    parts.push(
      `Wealthfolio has no newer prices than ${date(row.staleSince)} for this month end, so its gain and return can't be worked out.`,
    );
  }
  if (row.openStaleSince) {
    parts.push(
      `The month starts from a value with prices from ${date(row.openStaleSince)}, so its gain and return can't be worked out.`,
    );
  }
  if (row.excludedDays > 0) {
    const days = row.excludedDays === 1 ? "1 day" : `${row.excludedDays} days`;
    parts.push(`${days} left out of the return: Wealthfolio couldn't value the holdings or doesn't know a deposit's size.`);
  }
  if (row.flowUnknown) {
    parts.push(
      row.gainFlowUnknown
        ? "A deposit or withdrawal of unknown size, so neither net deposits nor the gain can be worked out."
        : "A deposit or withdrawal of unknown size, so net deposits can't be worked out.",
    );
  } else if (row.gainFlowUnknown) {
    parts.push(
      "A deposit or withdrawal of unknown size on a day Wealthfolio couldn't value, before this month's first value, so the gain can't be worked out.",
    );
  }
  if (flowsShifted(row)) {
    parts.push(
      "A deposit or withdrawal fell on a day Wealthfolio couldn't value, so the gain counts it in the month whose value first includes it.",
    );
  }
  return parts.join(" ");
}
