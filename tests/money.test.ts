import { describe, expect, it } from "vitest";
import {
  evaluateMoneyEquals,
  expandMoneyShorthand,
  formatCompactMagnitude,
  formatGroupedInteger,
  formatInputAmount,
  formatMoney,
  formatSouthAsianInteger,
  formatStandardInteger,
  fromMinorUnits,
  hasMoneyExpression,
  parseMoneyInput,
  toMinorUnits
} from "../src/logic/money";
import type { MoneyFormatOptions } from "../src/types";

describe("money minor-unit conversions", () => {
  it("converts floating point numbers cleanly without drift", () => {
    expect(toMinorUnits(0.1) + toMinorUnits(0.2)).toBe(30);
    expect(toMinorUnits(19.99)).toBe(1999);
    expect(toMinorUnits(450.5)).toBe(45050);
    expect(toMinorUnits(-0)).toBe(0);
    expect(fromMinorUnits(45050)).toBe(450.5);
    expect(fromMinorUnits(0)).toBe(0);
  });

  it("throws on non-finite numbers", () => {
    expect(() => toMinorUnits(Number.NaN)).toThrow();
    expect(() => toMinorUnits(Number.POSITIVE_INFINITY)).toThrow();
  });
});

describe("parseMoneyInput", () => {
  it("parses valid positive numbers with commas, currency symbols, and decimals", () => {
    expect(parseMoneyInput("500")).toBe(50000);
    expect(parseMoneyInput("12,500")).toBe(1250000);
    expect(parseMoneyInput("1,00,000.5")).toBe(10000050);
    expect(parseMoneyInput("৳ 450.50", { currencySymbol: "৳" })).toBe(45050);
    expect(parseMoneyInput(".75")).toBe(75);
    expect(parseMoneyInput("19.99")).toBe(1999);
  });

  it("respects allowZero option", () => {
    expect(parseMoneyInput("0")).toBeNull();
    expect(parseMoneyInput("0.00")).toBeNull();
    expect(parseMoneyInput("0", { allowZero: true })).toBe(0);
    expect(parseMoneyInput("0.00", { allowZero: true })).toBe(0);
  });

  it("parses k/K shorthand cleanly without floating-point drift", () => {
    expect(parseMoneyInput("5k")).toBe(500000);
    expect(parseMoneyInput("5K")).toBe(500000);
    expect(parseMoneyInput("5.5k")).toBe(550000);
    expect(parseMoneyInput("1.25k")).toBe(125000);
    expect(parseMoneyInput(".5k")).toBe(50000);
    expect(parseMoneyInput("৳ 5k", { currencySymbol: "৳" })).toBe(500000);
    expect(parseMoneyInput("5k", { currencySymbol: "K" })).toBe(500000);
    expect(parseMoneyInput("K 5k", { currencySymbol: "K" })).toBe(500000);
    expect(parseMoneyInput("5k K", { currencySymbol: "K" })).toBe(500000);
    expect(parseMoneyInput("1.2345k")).toBe(123450);
    expect(parseMoneyInput("0k", { allowZero: true })).toBe(0);
    expect(parseMoneyInput("0k")).toBeNull();
    expect(parseMoneyInput("k")).toBeNull();
    expect(parseMoneyInput("5kk")).toBeNull();
    expect(parseMoneyInput("-5k")).toBeNull();
    expect(parseMoneyInput("5.123456k")).toBeNull();
  });

  it("expands k/K shorthand strings for live input auto-conversion", () => {
    expect(expandMoneyShorthand("5k", "৳")).toBe("5000");
    expect(expandMoneyShorthand("5K", "৳")).toBe("5000");
    expect(expandMoneyShorthand("5.5k", "৳")).toBe("5500");
    expect(expandMoneyShorthand("1.2345k", "৳")).toBe("1234.50");
    expect(expandMoneyShorthand(".5k", "৳")).toBe("500");
    expect(expandMoneyShorthand("0k", "৳")).toBe("0");
    expect(expandMoneyShorthand("5000", "৳")).toBeNull();
    expect(expandMoneyShorthand("k", "৳")).toBeNull();
    expect(expandMoneyShorthand("-5k", "৳")).toBeNull();
  });

  it("rejects empty, negative, or invalid inputs", () => {
    expect(parseMoneyInput("")).toBeNull();
    expect(parseMoneyInput("   ")).toBeNull();
    expect(parseMoneyInput("-100")).toBeNull();
    expect(parseMoneyInput("12.345")).toBeNull();
    expect(parseMoneyInput("abc")).toBeNull();
    expect(parseMoneyInput("12..3")).toBeNull();
  });

  it("parses inline + and - math expressions in minor units", () => {
    expect(parseMoneyInput("250+180")).toBe(43000);
    expect(parseMoneyInput("500-50")).toBe(45000);
    expect(parseMoneyInput("500\u221250")).toBe(45000);
    expect(parseMoneyInput("120 + 85 - 40")).toBe(16500);
    expect(parseMoneyInput("0.1+0.2")).toBe(30);
    expect(parseMoneyInput("5k+2.5k")).toBe(750000);
    expect(parseMoneyInput("৳500 + ৳250", { currencySymbol: "৳" })).toBe(75000);
    expect(parseMoneyInput("500-500")).toBeNull();
    expect(parseMoneyInput("500-500", { allowZero: true })).toBe(0);
    expect(parseMoneyInput("100-500", { allowZero: true })).toBeNull();
    expect(parseMoneyInput("250+")).toBeNull();
    expect(parseMoneyInput("250++50")).toBeNull();
    expect(parseMoneyInput("+250")).toBeNull();
  });

  it("detects infix math expressions, expands k inside expressions, and evaluates trailing =", () => {
    expect(hasMoneyExpression("250+180")).toBe(true);
    expect(hasMoneyExpression("500\u221250")).toBe(true);
    expect(hasMoneyExpression("250+")).toBe(true);
    expect(hasMoneyExpression("500")).toBe(false);
    expect(hasMoneyExpression("-100")).toBe(false);

    expect(expandMoneyShorthand("5000+2k", "৳")).toBe("5000+2000");
    expect(expandMoneyShorthand("5000-1.5k", "৳")).toBe("5000-1500");
    expect(expandMoneyShorthand("5000\u22122k", "৳")).toBe("5000\u22122000");

    expect(evaluateMoneyEquals("250+180=", "৳")).toBe("430");
    expect(evaluateMoneyEquals("5k-1.5k=", "৳")).toBe("3500");
    expect(evaluateMoneyEquals("100-500=", "৳")).toBeNull();
    expect(evaluateMoneyEquals("250+180", "৳")).toBeNull();
  });
});

describe("currency formatting and display options", () => {
  it("supports standard, south-asian, and ungrouped integer formatting", () => {
    expect(formatStandardInteger("0")).toBe("0");
    expect(formatStandardInteger("12500")).toBe("12,500");
    expect(formatStandardInteger("100000")).toBe("100,000");
    expect(formatStandardInteger("12345678")).toBe("12,345,678");

    expect(formatSouthAsianInteger("100000")).toBe("1,00,000");
    expect(formatSouthAsianInteger("1234567")).toBe("12,34,567");
    expect(formatSouthAsianInteger("12345678")).toBe("1,23,45,678");

    expect(formatGroupedInteger("100000", "standard")).toBe("100,000");
    expect(formatGroupedInteger("100000", "south-asian")).toBe("1,00,000");
    expect(formatGroupedInteger("100000", "none")).toBe("100000");
  });

  it("formats currency with default standard grouping, prefix symbol, and auto decimals", () => {
    expect(formatMoney(0, "৳")).toBe("৳0");
    expect(formatMoney(1250000, "৳")).toBe("৳12,500");
    expect(formatMoney(10000000, "৳")).toBe("৳100,000");
    expect(formatMoney(45050, "৳")).toBe("৳450.50");
    expect(formatMoney(1005, "৳")).toBe("৳10.05");
    expect(formatMoney(-25000, "৳")).toBe("-৳250");
    expect(formatMoney(-125050, "৳")).toBe("-৳1,250.50");
    expect(formatMoney(125000, "$")).toBe("$1,250");
  });

  it("supports suffix symbol, decimal modes, and compact k/M formatting", () => {
    const suffixSouthAsian: MoneyFormatOptions = {
      currencySymbol: "৳",
      currencyPosition: "suffix",
      numberGrouping: "south-asian",
      decimalDisplay: "always"
    };
    expect(formatMoney(10000000, suffixSouthAsian)).toBe("1,00,000.00 ৳");
    expect(formatMoney(-25000, suffixSouthAsian)).toBe("-250.00 ৳");

    const wholeOnly: MoneyFormatOptions = {
      currencySymbol: "৳",
      currencyPosition: "prefix",
      numberGrouping: "none",
      decimalDisplay: "none"
    };
    expect(formatMoney(45075, wholeOnly)).toBe("৳451");
    expect(formatMoney(-20, wholeOnly)).toBe("৳0");

    expect(formatCompactMagnitude(95000)).toBeNull();
    expect(formatCompactMagnitude(500000)).toBe("5k");
    expect(formatCompactMagnitude(550000)).toBe("5.5k");
    expect(formatCompactMagnitude(125000)).toBe("1.25k");
    expect(formatCompactMagnitude(99999999)).toBe("1M");
    expect(formatCompactMagnitude(120000000)).toBe("1.2M");
    expect(formatCompactMagnitude(99999999999)).toBe("1B");
    expect(formatCompactMagnitude(100000000000)).toBe("1B");
    expect(formatCompactMagnitude(125000000000)).toBe("1.25B");

    const compactOpts: MoneyFormatOptions = {
      currencySymbol: "৳",
      currencyPosition: "prefix",
      numberGrouping: "standard",
      decimalDisplay: "auto",
      compact: true
    };
    expect(formatMoney(95000, compactOpts)).toBe("৳950");
    expect(formatMoney(500000, compactOpts)).toBe("৳5k");
    expect(formatMoney(-1500000, compactOpts)).toBe("-৳15k");
    expect(formatMoney(1250000, { ...compactOpts, currencyPosition: "suffix" })).toBe("12.5k ৳");
  });

  it("formats ungrouped input values", () => {
    expect(formatInputAmount(0)).toBe("0");
    expect(formatInputAmount(1500000)).toBe("15000");
    expect(formatInputAmount(45050)).toBe("450.50");
    expect(formatInputAmount(105)).toBe("1.05");
  });
});
