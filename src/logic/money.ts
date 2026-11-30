import type { MinorUnits } from "../types";

/** Converts a major-unit number (e.g. 450.5) to integer minor units (45050). */
export function toMinorUnits(major: number): MinorUnits {
  if (!Number.isFinite(major)) {
    throw new Error(`Invalid monetary value: ${String(major)}`);
  }
  const rounded = Math.round(major * 100);
  return rounded === 0 ? 0 : rounded;
}

/** Converts integer minor units back to major units for YAML serialization. */
export function fromMinorUnits(minor: MinorUnits): number {
  const normalized = Math.round(minor);
  if (normalized === 0) {
    return 0;
  }
  return normalized / 100;
}

/**
 * Parses a user-entered monetary string into exact integer minor units.
 * Accepts optional commas, whitespace, an optional currency symbol prefix/suffix,
 * and an optional trailing `k`/`K` shorthand multiplier (e.g. `5k` -> 5000).
 * Returns null for empty, negative, non-numeric, or over-precise inputs.
 */
export function parseMoneyInput(
  raw: string,
  options?: { allowZero?: boolean; currencySymbol?: string }
): MinorUnits | null {
  let cleaned = raw.trim();
  if (!cleaned) {
    return null;
  }

  const symbol = options?.currencySymbol?.trim();
  if (symbol) {
    cleaned = cleaned.split(symbol).join("");
  }

  // Strip spaces and thousands separators
  cleaned = cleaned.replace(/[\s,]/g, "");

  // Allow leading dot like ".50" -> "0.50" or ".5k" -> "0.5k"
  if (cleaned.startsWith(".")) {
    cleaned = `0${cleaned}`;
  }

  const match = /^(\d+)(?:\.(\d+))?([kK])?$/.exec(cleaned);
  if (!match) {
    return null;
  }

  const wholePart = Number.parseInt(match[1] ?? "0", 10);
  const fracRaw = match[2] ?? "";
  const hasK = Boolean(match[3]);

  if (!Number.isSafeInteger(wholePart)) {
    return null;
  }

  let minor: number;
  if (hasK) {
    if (fracRaw.length > 5) {
      return null;
    }
    const fracPart = fracRaw.length === 0
      ? 0
      : Number.parseInt(fracRaw.padEnd(5, "0"), 10);
    minor = wholePart * 100000 + fracPart;
  } else {
    if (fracRaw.length > 2) {
      return null;
    }
    const fracPart = fracRaw.length === 0
      ? 0
      : Number.parseInt(fracRaw.padEnd(2, "0"), 10);
    minor = wholePart * 100 + fracPart;
  }

  if (!Number.isSafeInteger(minor)) {
    return null;
  }

  const allowZero = options?.allowZero ?? false;
  if (!allowZero && minor <= 0) {
    return null;
  }

  return minor;
}

/**
 * Expands `k`/`K` shorthand (e.g. `"5k"` -> `"5000"`, `"5.5k"` -> `"5500"`)
 * for live input auto-conversion. Returns `null` if the input does not end with `k`/`K`
 * or is invalid.
 */
export function expandMoneyShorthand(
  raw: string,
  currencySymbol?: string
): string | null {
  const trimmed = raw.trim();
  if (!/[kK]$/.test(trimmed)) {
    return null;
  }
  const minor = parseMoneyInput(trimmed, {
    allowZero: true,
    currencySymbol
  });
  if (minor === null) {
    return null;
  }
  return formatInputAmount(minor);
}

/**
 * Formats a non-negative integer string using South Asian (Bangladeshi/Indian) grouping:
 * last 3 digits, then groups of 2 from right to left (e.g. 100000 -> "1,00,000").
 */
export function formatSouthAsianInteger(absIntStr: string): string {
  const digits = absIntStr.replace(/^0+(?=\d)/, "");
  if (digits.length <= 3) {
    return digits;
  }

  const lastThree = digits.slice(-3);
  const prefix = digits.slice(0, -3);
  const pairs: string[] = [];

  for (let i = prefix.length; i > 0; i -= 2) {
    const start = Math.max(0, i - 2);
    pairs.unshift(prefix.slice(start, i));
  }

  return `${pairs.join(",")},${lastThree}`;
}

/**
 * Formats integer minor units with prefix currency symbol and South Asian grouping.
 * Hides `.00` for whole amounts and shows 2 decimal digits when fractional.
 */
export function formatMoney(minor: MinorUnits, currencySymbol: string): string {
  const rounded = Math.round(minor);
  const isNegative = rounded < 0;
  const absMinor = Math.abs(rounded);

  const whole = Math.floor(absMinor / 100);
  const cents = absMinor % 100;

  const groupedWhole = formatSouthAsianInteger(String(whole));
  const amountText = cents === 0
    ? groupedWhole
    : `${groupedWhole}.${String(cents).padStart(2, "0")}`;

  const symbol = currencySymbol || "৳";
  return isNegative ? `-${symbol}${amountText}` : `${symbol}${amountText}`;
}

/** Formats minor units as an ungrouped numeric string suitable for pre-filling input boxes. */
export function formatInputAmount(minor: MinorUnits): string {
  const rounded = Math.round(minor);
  const isNegative = rounded < 0;
  const absMinor = Math.abs(rounded);
  const whole = Math.floor(absMinor / 100);
  const cents = absMinor % 100;

  const base = cents === 0
    ? String(whole)
    : `${whole}.${String(cents).padStart(2, "0")}`;

  return isNegative && absMinor > 0 ? `-${base}` : base;
}
