import type { MinorUnits, MoneyFormatOptions, NumberGrouping } from "../types";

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
 * Parses a single non-negative monetary term (no `+`/`-` operators),
 * accepting optional commas, whitespace, an optional currency symbol prefix/suffix,
 * and an optional trailing `k`/`K` shorthand multiplier (e.g. `5k` -> 5000).
 */
export function parseMoneyTerm(
  raw: string,
  currencySymbol?: string
): MinorUnits | null {
  let cleaned = raw.trim();
  if (!cleaned) {
    return null;
  }

  const symbol = currencySymbol?.trim();
  if (symbol) {
    if (cleaned.startsWith(symbol)) {
      cleaned = cleaned.slice(symbol.length).trim();
    }
    if (cleaned.endsWith(symbol)) {
      const before = cleaned.slice(0, -symbol.length);
      const isSingleK = symbol.toLowerCase() === "k";
      if (!isSingleK || /\s$/.test(before)) {
        cleaned = before.trim();
      }
    }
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

  return minor;
}

/**
 * Returns true when `raw` contains an infix `+` or `-` (or Unicode `−`) operator
 * after the first character (so a standalone negative number like `"-100"` returns false).
 */
export function hasMoneyExpression(raw: string): boolean {
  const normalized = raw.trim().replace(/\u2212/g, "-");
  if (normalized.length <= 1) {
    return false;
  }
  return /[+-]/.test(normalized.slice(1));
}

/**
 * Parses a user-entered monetary string or inline `+`/`-` expression into exact
 * integer minor units. Accepts optional commas, whitespace, an optional currency symbol
 * prefix/suffix, Unicode minus (`−`), and trailing `k`/`K` shorthand multipliers per term
 * (e.g. `250+180`, `5k+2.5k`, `500 - 50`).
 * Returns null for empty, negative-result, non-numeric, or over-precise inputs.
 */
export function parseMoneyInput(
  raw: string,
  options?: { allowZero?: boolean; currencySymbol?: string }
): MinorUnits | null {
  const normalized = raw.trim().replace(/\u2212/g, "-");
  if (!normalized || normalized.startsWith("+") || normalized.startsWith("-")) {
    return null;
  }

  const parts = normalized.split(/([+-])/);
  if (parts.length % 2 === 0) {
    return null;
  }

  const first = parseMoneyTerm(parts[0] ?? "", options?.currencySymbol);
  if (first === null) {
    return null;
  }

  let total = first;
  for (let i = 1; i < parts.length; i += 2) {
    const op = parts[i];
    const termRaw = parts[i + 1] ?? "";
    const term = parseMoneyTerm(termRaw, options?.currencySymbol);
    if (term === null) {
      return null;
    }
    total = op === "-" ? total - term : total + term;
    if (!Number.isSafeInteger(total)) {
      return null;
    }
  }

  if (total < 0) {
    return null;
  }

  const allowZero = options?.allowZero ?? false;
  if (!allowZero && total <= 0) {
    return null;
  }

  return total;
}

/**
 * Evaluates a trailing `=` on a monetary input (e.g. `"250+180="` -> `"430"`).
 * Returns `null` when the input does not end with `=` or the expression is invalid.
 */
export function evaluateMoneyEquals(
  raw: string,
  currencySymbol?: string
): string | null {
  const trimmedEnd = raw.trimEnd();
  if (!trimmedEnd.endsWith("=")) {
    return null;
  }
  const before = trimmedEnd.slice(0, -1).trim();
  if (!before) {
    return null;
  }
  const minor = parseMoneyInput(before, {
    allowZero: true,
    currencySymbol
  });
  if (minor === null) {
    return null;
  }
  return formatInputAmount(minor);
}

/**
 * Expands `k`/`K` shorthand (e.g. `"5k"` -> `"5000"`, `"5.5k"` -> `"5500"`,
 * `"5000+2k"` -> `"5000+2000"`) for live input auto-conversion.
 * Returns `null` if the input does not end with `k`/`K` or is invalid.
 */
export function expandMoneyShorthand(
  raw: string,
  currencySymbol?: string
): string | null {
  const trimmed = raw.trim();
  if (!/[kK]$/.test(trimmed)) {
    return null;
  }

  const normalized = trimmed.replace(/\u2212/g, "-");
  const lastPlus = normalized.lastIndexOf("+");
  const lastMinus = normalized.lastIndexOf("-");
  const lastOpIdx = Math.max(lastPlus, lastMinus);

  if (lastOpIdx > 0) {
    const leadingOffset = raw.length - raw.trimStart().length;
    const exactPrefix = raw.slice(0, leadingOffset + lastOpIdx + 1);
    const tail = normalized.slice(lastOpIdx + 1);
    if (!exactPrefix.trim() || /^[+\-\u2212]$/.test(exactPrefix.trim())) {
      return null;
    }
    const termMinor = parseMoneyTerm(tail, currencySymbol);
    if (termMinor === null) {
      return null;
    }
    return `${exactPrefix}${formatInputAmount(termMinor)}`;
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
 * Formats a non-negative integer string using standard 3-digit grouping
 * (e.g. 100000 -> "100,000", 12345678 -> "12,345,678").
 */
export function formatStandardInteger(absIntStr: string): string {
  const digits = absIntStr.replace(/^0+(?=\d)/, "");
  if (digits.length <= 3) {
    return digits;
  }

  const groups: string[] = [];
  for (let i = digits.length; i > 0; i -= 3) {
    const start = Math.max(0, i - 3);
    groups.unshift(digits.slice(start, i));
  }
  return groups.join(",");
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

/** Formats a non-negative integer string according to the chosen grouping style. */
export function formatGroupedInteger(absIntStr: string, grouping: NumberGrouping): string {
  if (grouping === "south-asian") {
    return formatSouthAsianInteger(absIntStr);
  }
  if (grouping === "none") {
    return absIntStr.replace(/^0+(?=\d)/, "");
  }
  return formatStandardInteger(absIntStr);
}

/**
 * Formats an absolute minor-unit magnitude >= 1,000 major units using `k` / `M`
 * with up to 2 trimmed decimals (e.g. `5k`, `5.5k`, `1.25k`, `1.2M`).
 * Returns `null` when under 1,000 major units so regular formatting applies.
 */
export function formatCompactMagnitude(absMinor: number): string | null {
  if (absMinor < 100_000) {
    return null;
  }

  let suffix = "k";
  let hundredths = Math.round((absMinor * 100) / 100_000);

  if (absMinor >= 100_000_000 || hundredths >= 100_000) {
    suffix = "M";
    hundredths = Math.round((absMinor * 100) / 100_000_000);
  }

  if (absMinor >= 100_000_000_000 || hundredths >= 100_000) {
    suffix = "B";
    hundredths = Math.round((absMinor * 100) / 100_000_000_000);
  }

  const whole = Math.floor(hundredths / 100);
  const frac = hundredths % 100;

  if (frac === 0) {
    return `${whole}${suffix}`;
  }
  if (frac % 10 === 0) {
    return `${whole}.${Math.floor(frac / 10)}${suffix}`;
  }
  return `${whole}.${String(frac).padStart(2, "0")}${suffix}`;
}

/**
 * Formats integer minor units using the configured currency symbol, position,
 * digit grouping, decimal display mode, and optional compact `k`/`M` mode.
 */
export function formatMoney(
  minor: MinorUnits,
  optionsOrSymbol: string | MoneyFormatOptions
): string {
  const options: MoneyFormatOptions = typeof optionsOrSymbol === "string"
    ? {
        currencySymbol: optionsOrSymbol || "৳",
        currencyPosition: "prefix",
        numberGrouping: "standard",
        decimalDisplay: "auto",
        compact: false
      }
    : optionsOrSymbol;

  const rounded = Math.round(minor);
  let isNegative = rounded < 0;
  const absMinor = Math.abs(rounded);

  let amountText: string | null = options.compact
    ? formatCompactMagnitude(absMinor)
    : null;

  if (amountText === null) {
    if (options.decimalDisplay === "none") {
      const whole = Math.round(absMinor / 100);
      if (whole === 0) {
        isNegative = false;
      }
      amountText = formatGroupedInteger(String(whole), options.numberGrouping);
    } else {
      const whole = Math.floor(absMinor / 100);
      const cents = absMinor % 100;
      const groupedWhole = formatGroupedInteger(String(whole), options.numberGrouping);
      amountText = options.decimalDisplay === "always" || cents !== 0
        ? `${groupedWhole}.${String(cents).padStart(2, "0")}`
        : groupedWhole;
    }
  }

  const symbol = options.currencySymbol || "৳";
  if (options.currencyPosition === "suffix") {
    return isNegative ? `-${amountText} ${symbol}` : `${amountText} ${symbol}`;
  }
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
