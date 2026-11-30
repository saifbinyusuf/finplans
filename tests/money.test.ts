import { describe, expect, it } from "vitest";
import {
  formatInputAmount,
  formatMoney,
  formatSouthAsianInteger,
  fromMinorUnits,
  parseMoneyInput,
  toMinorUnits
} from "../src/logic/money";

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

  it("rejects empty, negative, or invalid inputs", () => {
    expect(parseMoneyInput("")).toBeNull();
    expect(parseMoneyInput("   ")).toBeNull();
    expect(parseMoneyInput("-100")).toBeNull();
    expect(parseMoneyInput("12.345")).toBeNull();
    expect(parseMoneyInput("abc")).toBeNull();
    expect(parseMoneyInput("12..3")).toBeNull();
  });
});

describe("South Asian currency formatting", () => {
  it("groups digits using South Asian lakh/crore boundaries", () => {
    expect(formatSouthAsianInteger("0")).toBe("0");
    expect(formatSouthAsianInteger("999")).toBe("999");
    expect(formatSouthAsianInteger("1000")).toBe("1,000");
    expect(formatSouthAsianInteger("12500")).toBe("12,500");
    expect(formatSouthAsianInteger("100000")).toBe("1,00,000");
    expect(formatSouthAsianInteger("1234567")).toBe("12,34,567");
    expect(formatSouthAsianInteger("12345678")).toBe("1,23,45,678");
  });

  it("formats currency with prefix symbol, hiding .00 and showing fractional cents", () => {
    expect(formatMoney(0, "৳")).toBe("৳0");
    expect(formatMoney(1250000, "৳")).toBe("৳12,500");
    expect(formatMoney(10000000, "৳")).toBe("৳1,00,000");
    expect(formatMoney(45050, "৳")).toBe("৳450.50");
    expect(formatMoney(1005, "৳")).toBe("৳10.05");
    expect(formatMoney(-25000, "৳")).toBe("-৳250");
    expect(formatMoney(-125050, "৳")).toBe("-৳1,250.50");
    expect(formatMoney(125000, "$")).toBe("$1,250");
  });

  it("formats ungrouped input values", () => {
    expect(formatInputAmount(0)).toBe("0");
    expect(formatInputAmount(1500000)).toBe("15000");
    expect(formatInputAmount(45050)).toBe("450.50");
    expect(formatInputAmount(105)).toBe("1.05");
  });
});
