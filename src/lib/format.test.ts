import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { shortAmountFormatter, shortParts, type ShortAmountFormatting } from "./format.ts";

test("short amounts keep the same decimals within a band", () => {
  assert.deepEqual(shortParts(850), [850, "", 0]);
  assert.deepEqual(shortParts(1000), [1, "k", 1]); // "1,0k", not "1k"
  assert.deepEqual(shortParts(3600), [3.6, "k", 1]);
  assert.deepEqual(shortParts(123_000), [123, "k", 0]);
  assert.deepEqual(shortParts(1_230_000), [1.23, "M", 2]);
});

test("the band is picked after rounding", () => {
  assert.equal(shortParts(999.6)[1], "k"); // "1,0k", not "1000"
  assert.equal(shortParts(99_960)[2], 0); // "100k", not "100,0k"
  assert.equal(shortParts(999_600)[1], "M"); // "1,00M", not "1000k"
  assert.equal(shortParts(-999_600)[1], "M");
});

test("something that rounds to zero is 0, never -0", () => {
  assert.ok(Object.is(shortParts(-0.3)[0], 0));
  assert.ok(Object.is(shortParts(0.3)[0], 0));
});

/** Formatting as Wealthfolio does it, in one locale, optionally wrapped as on right-to-left pages. */
function formatting(locale: string, { rtl = false } = {}): ShortAmountFormatting {
  const wrap = (s: string) => (rtl ? `⁨${s}⁩` : s);
  return {
    formatAmount: (v, currency) => wrap(new Intl.NumberFormat(locale, { style: "currency", currency }).format(v)),
    formatDecimalAmount: (v, _currency, options) => wrap(new Intl.NumberFormat(locale, options).format(v)),
    formatCurrencySymbol: (currency) =>
      wrap(
        new Intl.NumberFormat(locale, { style: "currency", currency })
          .formatToParts(0)
          .find((p) => p.type === "currency")!.value,
      ),
  };
}

describe("short amounts", () => {
  test("follow the region's symbol position and separators", () => {
    const us = shortAmountFormatter(formatting("en-US"), "USD");
    assert.equal(us(12_345), "$12.3k");
    assert.equal(us(-12_345), "-$12.3k");
    const de = shortAmountFormatter(formatting("de-DE"), "EUR");
    assert.equal(de(12_345), "12,3k €");
    assert.equal(de(-12_345), "-12,3k €");
  });

  test("add a plus only when asked, and never to zero", () => {
    const us = shortAmountFormatter(formatting("en-US"), "USD");
    assert.equal(us(850, true), "+$850");
    assert.equal(us(0.3, true), "$0");
    assert.equal(us(-850, true), "-$850");
  });

  test("keep the region's own minus sign in front of the symbol", () => {
    const sv = shortAmountFormatter(formatting("sv-SE"), "SEK");
    assert.equal(sv(-12_345), "−12,3k kr");
    const fa = shortAmountFormatter(formatting("fa-IR"), "USD");
    const s = fa(-12_345);
    assert.ok(s.startsWith("−$"), s);
  });

  test("on right-to-left pages, put the sign first and keep the amount isolated", () => {
    const us = shortAmountFormatter(formatting("en-US", { rtl: true }), "USD");
    assert.equal(us(-12_345), "⁨-$12.3k⁩");
    assert.equal(us(12_345, true), "⁨+$12.3k⁩");
    const de = shortAmountFormatter(formatting("de-DE", { rtl: true }), "EUR");
    assert.equal(de(-12_345), "⁨-12,3k €⁩");
  });

  test("format the number in the region set for the currency", () => {
    // Global region US, but euros set to show the German way.
    const us = formatting("en-US");
    const de = formatting("de-DE");
    const mixed: ShortAmountFormatting = {
      ...us,
      formatAmount: (v, c) => (c === "EUR" ? de : us).formatAmount(v, c),
      formatDecimalAmount: (v, c, o) => (c === "EUR" ? de : us).formatDecimalAmount(v, c, o),
    };
    assert.equal(shortAmountFormatter(mixed, "EUR")(1_234_567), "1,23M €");
    assert.equal(shortAmountFormatter(mixed, "USD")(1_234_567), "$1.23M");
  });
});
