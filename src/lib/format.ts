/**
 * The number, unit and decimals for a short amount. The band is picked after
 * rounding, so 999 950 becomes "1,00M" rather than "1000k", and anything that
 * rounds to zero is a plain 0, never "-0".
 */
export function shortParts(v: number): [number, string, number] {
  const a = Math.abs(v);
  if (a >= 999_500) return [v / 1e6, "M", 2];
  if (a >= 99_950) return [v / 1e3, "k", 0];
  if (a >= 999.5) return [v / 1e3, "k", 1];
  return [Math.round(v) || 0, "", 0];
}

/** The host formatting functions a short amount is built from. */
export interface ShortAmountFormatting {
  formatAmount: (value: number, currency: string) => string;
  formatDecimalAmount: (
    value: number,
    currency: string,
    options?: { minimumFractionDigits?: number; maximumFractionDigits?: number },
  ) => string;
  formatCurrencySymbol: (currency: string) => string;
}

/** The direction marks Wealthfolio's stripBidiControls removes. */
const BIDI_CONTROLS = /[؜‎‏⁦-⁩]/gu;
const FIRST_STRONG_ISOLATE = "⁨";
const POP_DIRECTIONAL_ISOLATE = "⁩";

const strip = (s: string) => s.replace(BIDI_CONTROLS, "");

/**
 * Short amounts for table cells: "850 €", "1,0k €", "12,3k €", "123k €",
 * "1,23M €", with the decimals Wealthfolio's formatCompactAmount uses, always
 * shown so a column reads evenly. That function writes the locale's own words
 * ("12,3 mil €" in Spanish), so "k" and "M" are added here; the number,
 * separators, minus sign and symbol position follow the region set for the
 * currency.
 *
 * The number is formatted without its sign and the sign is put in front of
 * the whole amount, so "-$12.3k" never becomes "$-12.3k". On right-to-left
 * pages Wealthfolio wraps each formatted value in direction marks; they are
 * taken off the pieces and put back around the result.
 */
export function shortAmountFormatter(f: ShortAmountFormatting, currency: string) {
  const one = f.formatAmount(1, currency);
  const isolated = one.startsWith(FIRST_STRONG_ISOLATE);
  const symbol = strip(f.formatCurrencySymbol(currency));
  const symbolFirst = /^[^\p{Nd}\s]/u.test(strip(one).trim());
  const minus =
    strip(f.formatDecimalAmount(-1, currency, { minimumFractionDigits: 0, maximumFractionDigits: 0 })).replace(
      /[\p{Nd}\s]/gu,
      "",
    ) || "-";

  /** `plus` adds a "+" to amounts above zero. */
  return (v: number, plus = false): string => {
    const [n, unit, digits] = shortParts(v);
    const num =
      strip(f.formatDecimalAmount(Math.abs(n), currency, { minimumFractionDigits: digits, maximumFractionDigits: digits })) +
      unit;
    const sign = n < 0 ? minus : plus && n > 0 ? "+" : "";
    const text = symbolFirst ? `${sign}${symbol}${num}` : `${sign}${num} ${symbol}`;
    return isolated ? FIRST_STRONG_ISOLATE + text + POP_DIRECTIONAL_ISOLATE : text;
  };
}
