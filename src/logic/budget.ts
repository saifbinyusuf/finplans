import {
  type ExpenseCategoryDef,
  type ExpenseEntry,
  type FundTransaction,
  type MinorUnits,
  type MonthBudgetSummary,
  type MonthExpenseItem,
  type MonthlyPlan,
  type PocketSummary,
  type RecurringConfig,
  type TimeFormat
} from "../types";
import { resolveExpenseCategory } from "./categories";
import { filterFundTransactionsForMonth } from "./funds";
export { getExpenseCategoryLabel, isExpenseCategory } from "./categories";

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
] as const;

export type MonthKind = "upcoming" | "current" | "past";

/** Validates a calendar month key in `YYYY-MM` format. */
export function isValidMonthKey(month: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) {
    return false;
  }
  const monthNum = Number.parseInt(match[2] ?? "0", 10);
  return monthNum >= 1 && monthNum <= 12;
}

/** Builds a `YYYY-MM` month key from a year and 0-based month index (0..11). */
export function buildMonthKey(year: number, monthIndex0: number): string {
  const safeMonth = Math.max(0, Math.min(11, Math.trunc(monthIndex0)));
  return `${year}-${String(safeMonth + 1).padStart(2, "0")}`;
}

/** Parses `YYYY-MM` into `{ year, monthIndex }` (0..11) or returns null if invalid. */
export function parseMonthKey(
  monthKey: string
): { year: number; monthIndex: number } | null {
  if (!isValidMonthKey(monthKey)) {
    return null;
  }
  const [yearStr, monthStr] = monthKey.split("-");
  const year = Number.parseInt(yearStr ?? "", 10);
  const monthIndex = Number.parseInt(monthStr ?? "", 10) - 1;
  if (!Number.isFinite(year) || monthIndex < 0 || monthIndex > 11) {
    return null;
  }
  return { year, monthIndex };
}

/** Advances a `YYYY-MM` key by one calendar month. */
export function getNextMonthKey(monthKey: string): string {
  const parsed = parseMonthKey(monthKey);
  if (!parsed) {
    return monthKey;
  }
  if (parsed.monthIndex === 11) {
    return buildMonthKey(parsed.year + 1, 0);
  }
  return buildMonthKey(parsed.year, parsed.monthIndex + 1);
}

/**
 * Picks the smartest default month key when planning a new month:
 * current month if uncreated, otherwise the first uncreated upcoming month.
 */
export function getDefaultNewMonthKey(
  existingMonths: string[],
  currentMonth: string
): string {
  const existingSet = new Set(existingMonths);
  if (!existingSet.has(currentMonth)) {
    return currentMonth;
  }
  let candidate = getNextMonthKey(currentMonth);
  for (let i = 0; i < 120; i++) {
    if (!existingSet.has(candidate)) {
      return candidate;
    }
    candidate = getNextMonthKey(candidate);
  }
  return candidate;
}

/** Classifies a `YYYY-MM` key relative to the current calendar month. */
export function classifyMonth(monthKey: string, currentMonth: string): MonthKind {
  if (monthKey > currentMonth) {
    return "upcoming";
  }
  if (monthKey < currentMonth) {
    return "past";
  }
  return "current";
}

/** Returns the local calendar month key (`YYYY-MM`). */
export function getCurrentMonthKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/** Formats `"2026-11"` into `"November 2026"`. */
export function formatMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) {
    return monthKey;
  }
  const year = match[1];
  const monthIdx = Number.parseInt(match[2] ?? "0", 10) - 1;
  const monthName = MONTH_NAMES[monthIdx];
  if (!monthName) {
    return monthKey;
  }
  return `${monthName} ${year}`;
}

/** Formats an ISO timestamp into a short readable local date/time string. */
export function formatLocalDateTime(iso: string, timeFormat: TimeFormat = "12h"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const monthAbbr = MONTH_NAMES[date.getMonth()]?.slice(0, 3) ?? "";
  const day = String(date.getDate()).padStart(2, "0");
  const rawHours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");

  if (timeFormat === "24h") {
    const hh24 = String(rawHours).padStart(2, "0");
    return `${monthAbbr} ${day}, ${hh24}:${minutes}`;
  }

  const period = rawHours >= 12 ? "PM" : "AM";
  const hh12 = rawHours % 12 || 12;
  return `${monthAbbr} ${day}, ${hh12}:${minutes} ${period}`;
}

/** Generates random lowercase alphanumeric characters using Web Crypto when available. */
export function generateRandomChars(length: number): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const result: string[] = [];

  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i++) {
      const byte = bytes[i] ?? 0;
      result.push(alphabet[byte % alphabet.length] ?? "a");
    }
    return result.join("");
  }

  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * alphabet.length);
    result.push(alphabet[idx] ?? "a");
  }
  return result.join("");
}

/** Generates a compact unique ID with an optional prefix (e.g. `pkt_a9k2m1`). */
export function generateShortId(prefix = ""): string {
  const token = generateRandomChars(6);
  return prefix ? `${prefix}_${token}` : token;
}

/** Creates a fresh monthly plan pre-filled from recurring templates (zero rollover). */
export function createInitialPlanFromRecurring(
  month: string,
  recurring: RecurringConfig
): MonthlyPlan {
  return {
    month,
    baseIncome: recurring.defaultIncome,
    extraIncomes: [],
    pockets: recurring.pockets.map((template) => ({
      id: template.id,
      name: template.name,
      amount: template.amount,
      isRecurring: true
    }))
  };
}

/**
 * Appends any recurring pocket templates that are not yet present in `plan.pockets`
 * (matched by template `id`), leaving existing pockets, income, and expenses untouched.
 */
export function mergeMissingRecurringPockets(
  plan: MonthlyPlan,
  recurring: RecurringConfig
): { plan: MonthlyPlan; addedCount: number } {
  const existingIds = new Set(plan.pockets.map((p) => p.id));
  const missing = recurring.pockets
    .filter((template) => !existingIds.has(template.id))
    .map((template) => ({
      id: template.id,
      name: template.name,
      amount: template.amount,
      isRecurring: true
    }));

  if (missing.length === 0) {
    return { plan, addedCount: 0 };
  }

  return {
    plan: {
      ...plan,
      pockets: [...plan.pockets, ...missing]
    },
    addedCount: missing.length
  };
}

/**
 * Reconciles each pocket's `isRecurring` flag in `plan` against the live recurring
 * template IDs without altering pocket IDs, names, amounts, or ordering.
 */
export function syncPlanRecurringFlags(
  plan: MonthlyPlan,
  recurring: RecurringConfig
): { plan: MonthlyPlan; changed: boolean } {
  const recurringIds = new Set(recurring.pockets.map((t) => t.id));
  let changed = false;

  const nextPockets = plan.pockets.map((pocket) => {
    const expected = recurringIds.has(pocket.id);
    if (pocket.isRecurring === expected) {
      return pocket;
    }
    changed = true;
    return {
      ...pocket,
      isRecurring: expected
    };
  });

  if (!changed) {
    return { plan, changed: false };
  }

  return {
    plan: {
      ...plan,
      pockets: nextPockets
    },
    changed: true
  };
}

/**
 * Computes all monthly summary metrics using integer minor units:
 * - `fundTransfersNet = sum(fund_to_month) - sum(month_to_fund)` for `plan.month`
 * - `totalIncome = baseIncome + sum(extraIncomes) + fundTransfersNet`
 * - `unallocated = totalIncome - sum(pocket.amount)`
 * - `pocket.remaining = pocket.amount - sum(pocket.expenses)`
 * - `totalRemaining = sum(pocket.remaining)` (excludes unallocated)
 */
export function computeMonthSummary(
  plan: MonthlyPlan,
  expenses: ExpenseEntry[],
  fundTransactions: FundTransaction[] = []
): MonthBudgetSummary {
  let extraIncomeTotal: MinorUnits = 0;
  for (const entry of plan.extraIncomes) {
    extraIncomeTotal += entry.amount;
  }

  const monthFundTransactions = filterFundTransactionsForMonth(fundTransactions, plan.month);
  let fundTransfersIn: MinorUnits = 0;
  let fundTransfersOut: MinorUnits = 0;
  for (const tx of monthFundTransactions) {
    if (tx.type === "fund_to_month") {
      fundTransfersIn += tx.amount;
    } else if (tx.type === "month_to_fund") {
      fundTransfersOut += tx.amount;
    }
  }
  const fundTransfersNet: MinorUnits = fundTransfersIn - fundTransfersOut;

  const totalIncome: MinorUnits = plan.baseIncome + extraIncomeTotal + fundTransfersNet;

  const grouped = new Map<string, ExpenseEntry[]>();
  for (const pocket of plan.pockets) {
    grouped.set(pocket.id, []);
  }

  for (const expense of expenses) {
    const list = grouped.get(expense.pocketId);
    if (list) {
      list.push(expense);
    }
  }

  let totalAllocated: MinorUnits = 0;
  let totalSpent: MinorUnits = 0;
  let totalRemaining: MinorUnits = 0;

  const pockets: PocketSummary[] = plan.pockets.map((pocket) => {
    const pocketExpenses = [...(grouped.get(pocket.id) ?? [])].sort((a, b) => {
      const timeCmp = b.createdAt.localeCompare(a.createdAt);
      if (timeCmp !== 0) {
        return timeCmp;
      }
      return b.filePath.localeCompare(a.filePath);
    });

    let spent: MinorUnits = 0;
    for (const item of pocketExpenses) {
      spent += item.amount;
    }

    const remaining: MinorUnits = pocket.amount - spent;
    totalAllocated += pocket.amount;
    totalSpent += spent;
    totalRemaining += remaining;

    return {
      pocket,
      spent,
      remaining,
      expenseCount: pocketExpenses.length,
      expenses: pocketExpenses
    };
  });

  const unallocated: MinorUnits = totalIncome - totalAllocated;

  return {
    month: plan.month,
    baseIncome: plan.baseIncome,
    extraIncomeTotal,
    fundTransfersIn,
    fundTransfersOut,
    fundTransfersNet,
    fundTransactions: monthFundTransactions,
    totalIncome,
    totalAllocated,
    totalSpent,
    unallocated,
    totalRemaining,
    pockets
  };
}

/**
 * Returns all valid (non-orphaned) expenses in a month mapped with their pocket name,
 * sorted newest-first by `createdAt` then `filePath`.
 */
export function getAllMonthExpensesSorted(
  plan: MonthlyPlan,
  expenses: ExpenseEntry[]
): MonthExpenseItem[] {
  const pocketNames = new Map<string, string>();
  for (const pocket of plan.pockets) {
    pocketNames.set(pocket.id, pocket.name);
  }

  const items: MonthExpenseItem[] = [];
  for (const expense of expenses) {
    const pocketName = pocketNames.get(expense.pocketId);
    if (pocketName !== undefined) {
      items.push({ ...expense, pocketName });
    }
  }

  return items.sort((a, b) => {
    const timeCmp = b.createdAt.localeCompare(a.createdAt);
    if (timeCmp !== 0) {
      return timeCmp;
    }
    return b.filePath.localeCompare(a.filePath);
  });
}

/**
 * Partitions pockets stably so active pockets (remaining !== 0, including
 * overspent pockets) come first and zero-remaining pockets sit at the bottom.
 */
export function orderPocketSummaries(pockets: PocketSummary[]): PocketSummary[] {
  const active: PocketSummary[] = [];
  const depleted: PocketSummary[] = [];

  for (const item of pockets) {
    if (item.remaining === 0) {
      depleted.push(item);
    } else {
      active.push(item);
    }
  }

  return [...active, ...depleted];
}

export type PocketFilter =
  | "all"
  | "active"
  | "overspent"
  | "depleted"
  | "recurring"
  | "one-off";

export const POCKET_FILTER_OPTIONS: ReadonlyArray<{ id: PocketFilter; label: string }> = [
  { id: "all", label: "All pockets" },
  { id: "active", label: "Active" },
  { id: "overspent", label: "Overspent" },
  { id: "depleted", label: "Depleted" },
  { id: "recurring", label: "Recurring" },
  { id: "one-off", label: "One-off" }
];

/** Filters pocket summaries by status or recurring type while preserving order. */
export function filterPocketSummaries(
  pockets: PocketSummary[],
  filter: PocketFilter
): PocketSummary[] {
  switch (filter) {
    case "all":
      return pockets;
    case "active":
      return pockets.filter((p) => p.remaining > 0);
    case "overspent":
      return pockets.filter((p) => p.remaining < 0);
    case "depleted":
      return pockets.filter((p) => p.remaining === 0);
    case "recurring":
      return pockets.filter((p) => p.pocket.isRecurring);
    case "one-off":
      return pockets.filter((p) => !p.pocket.isRecurring);
  }
}

/**
 * Returns the adjacent previous and next planned month keys relative to `currentMonthKey`,
 * sorting valid month keys chronologically and deduplicating them.
 */
export function getAdjacentMonthKeys(
  availableMonths: string[],
  currentMonthKey: string
): { prev: string | null; next: string | null } {
  const sorted = Array.from(new Set(availableMonths.filter(isValidMonthKey))).sort((a, b) =>
    a.localeCompare(b)
  );
  const idx = sorted.indexOf(currentMonthKey);
  if (idx !== -1) {
    return {
      prev: sorted[idx - 1] ?? null,
      next: sorted[idx + 1] ?? null
    };
  }

  let prev: string | null = null;
  let next: string | null = null;
  for (const month of sorted) {
    if (month < currentMonthKey) {
      prev = month;
    } else if (month > currentMonthKey && next === null) {
      next = month;
      break;
    }
  }
  return { prev, next };
}

export interface SpendProgress {
  spentPercent: number;
  remainingPercentLabel: string;
  isOverspent: boolean;
}

function formatPercent(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Computes clamped spend progress percentage (0..100), overspent flag, and
 * a compact remaining/over percentage caption (e.g. `"6.5% left"` or `"12% over"`).
 */
export function computeSpendProgress(
  spent: MinorUnits,
  budget: MinorUnits
): SpendProgress {
  if (budget <= 0) {
    if (spent > 0) {
      return {
        spentPercent: 100,
        remainingPercentLabel: "Over budget",
        isOverspent: true
      };
    }
    return {
      spentPercent: 0,
      remainingPercentLabel: "0% left",
      isOverspent: false
    };
  }

  if (spent > budget) {
    const overPct = ((spent - budget) / budget) * 100;
    return {
      spentPercent: 100,
      remainingPercentLabel: `${formatPercent(overPct)}% over`,
      isOverspent: true
    };
  }

  const clampedSpent = Math.max(0, spent);
  const spentPercent = Math.min(100, Math.max(0, Math.round((clampedSpent / budget) * 1000) / 10));
  const leftPct = Math.min(100, Math.max(0, ((budget - clampedSpent) / budget) * 100));
  return {
    spentPercent,
    remainingPercentLabel: `${formatPercent(leftPct)}% left`,
    isOverspent: false
  };
}

/** Formats only the local time portion of an ISO timestamp (e.g. `3:05 PM` or `15:05`). */
export function formatLocalTime(iso: string, timeFormat: TimeFormat = "12h"): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const rawHours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  if (timeFormat === "24h") {
    return `${String(rawHours).padStart(2, "0")}:${minutes}`;
  }
  const period = rawHours >= 12 ? "PM" : "AM";
  return `${rawHours % 12 || 12}:${minutes} ${period}`;
}

function localDayKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/** Heading for a local day: "Today", "Yesterday", or "10 Dec" (adds the year when not current). */
export function formatDayHeading(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "Unknown date";
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (localDayKey(date) === localDayKey(now)) {
    return "Today";
  }
  if (localDayKey(date) === localDayKey(yesterday)) {
    return "Yesterday";
  }
  const monthAbbr = MONTH_NAMES[date.getMonth()]?.slice(0, 3) ?? "";
  const base = `${date.getDate()} ${monthAbbr}`;
  return date.getFullYear() === now.getFullYear() ? base : `${base} ${date.getFullYear()}`;
}

/** Groups already-sorted entries by local day, preserving order. */
export function groupByLocalDay<T extends { createdAt: string }>(
  entries: T[],
  now: Date = new Date()
): Array<{ heading: string; items: T[] }> {
  const groups: Array<{ key: string; heading: string; items: T[] }> = [];
  for (const entry of entries) {
    const date = new Date(entry.createdAt);
    const key = Number.isNaN(date.getTime()) ? "unknown" : localDayKey(date);
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.items.push(entry);
    } else {
      groups.push({ key, heading: formatDayHeading(entry.createdAt, now), items: [entry] });
    }
  }
  return groups.map(({ heading, items }) => ({ heading, items }));
}

/**
 * Moves allocated budget between two pockets in a monthly plan without changing
 * total allocated budget or Unallocated.
 */
export function movePocketBudgetInPlan(
  plan: MonthlyPlan,
  fromPocketId: string,
  toPocketId: string,
  amount: MinorUnits
): MonthlyPlan {
  if (amount <= 0) {
    throw new Error("Amount must be greater than 0.");
  }
  if (fromPocketId === toPocketId) {
    throw new Error("Choose two different pockets.");
  }

  const fromPocket = plan.pockets.find((p) => p.id === fromPocketId);
  const toPocket = plan.pockets.find((p) => p.id === toPocketId);
  if (!fromPocket || !toPocket) {
    throw new Error("Pocket not found.");
  }
  if (amount > fromPocket.amount) {
    throw new Error(`Amount exceeds "${fromPocket.name}" budget.`);
  }

  return {
    ...plan,
    pockets: plan.pockets.map((p) => {
      if (p.id === fromPocketId) {
        return { ...p, amount: p.amount - amount };
      }
      if (p.id === toPocketId) {
        return { ...p, amount: p.amount + amount };
      }
      return p;
    })
  };
}

export interface ExpenseFeedFilter {
  pocketIds?: ReadonlySet<string> | null;
  categoryIds?: ReadonlySet<string> | null;
  query?: string;
}

/**
 * Filters a month's sorted expense feed by optional pocket IDs, resolved category IDs,
 * and a case-insensitive substring query matching note, pocket name, or category label.
 */
export function filterMonthExpenses(
  items: readonly MonthExpenseItem[],
  categories: readonly ExpenseCategoryDef[],
  filter: ExpenseFeedFilter
): MonthExpenseItem[] {
  const pocketIds = filter.pocketIds && filter.pocketIds.size > 0
    ? filter.pocketIds
    : null;
  const categoryIds = filter.categoryIds && filter.categoryIds.size > 0
    ? filter.categoryIds
    : null;
  const needle = filter.query?.trim().toLowerCase() ?? "";

  if (!pocketIds && !categoryIds && !needle) {
    return [...items];
  }

  return items.filter((item) => {
    if (pocketIds && !pocketIds.has(item.pocketId)) {
      return false;
    }

    const resolved = categoryIds || needle
      ? resolveExpenseCategory(item, categories)
      : null;

    if (categoryIds && resolved && !categoryIds.has(resolved.id)) {
      return false;
    }

    if (needle && resolved) {
      const noteMatch = item.note.toLowerCase().includes(needle);
      const pocketMatch = item.pocketName.toLowerCase().includes(needle);
      const catMatch = resolved.label.toLowerCase().includes(needle);
      if (!noteMatch && !pocketMatch && !catMatch) {
        return false;
      }
    }

    return true;
  });
}
