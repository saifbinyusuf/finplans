import {
  DEFAULT_EXPENSE_CATEGORIES,
  type ExpenseCategoryDef,
  type ExpenseEntry,
  type MinorUnits,
  OTHERS_CATEGORY_ID
} from "../types";
import type { TreemapInput } from "./treemap";

const OTHERS_FALLBACK: ExpenseCategoryDef = { id: OTHERS_CATEGORY_ID, label: "Others" };

/** Returns a fresh cloned copy of the built-in default expense categories. */
export function createDefaultExpenseCategories(): ExpenseCategoryDef[] {
  return DEFAULT_EXPENSE_CATEGORIES.map((item) => ({ ...item }));
}

function normalizeLabelWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * Sanitizes an unknown persisted category list:
 * - Non-array inputs fall back to defaults.
 * - Drops malformed/empty entries and deduplicates case-insensitively by id and label.
 * - Always appends `{ id: "others", label: "Others" }` as the final entry.
 */
export function normalizeExpenseCategories(raw: unknown): ExpenseCategoryDef[] {
  if (!Array.isArray(raw)) {
    return createDefaultExpenseCategories();
  }

  const seenIds = new Set<string>([OTHERS_CATEGORY_ID]);
  const seenLabels = new Set<string>(["others"]);
  const result: ExpenseCategoryDef[] = [];

  for (const item of raw) {
    if (typeof item !== "object" || item === null) {
      continue;
    }
    const record = item as { id?: unknown; label?: unknown };
    const id = typeof record.id === "string" ? record.id.trim() : "";
    const label = typeof record.label === "string" ? normalizeLabelWhitespace(record.label) : "";
    if (!id || !label) {
      continue;
    }
    const idKey = id.toLowerCase();
    const labelKey = label.toLowerCase();
    if (seenIds.has(idKey) || seenLabels.has(labelKey)) {
      continue;
    }
    seenIds.add(idKey);
    seenLabels.add(labelKey);
    result.push({ id, label });
  }

  result.push({ ...OTHERS_FALLBACK });
  return result;
}

/** Converts a display label into a unique lowercase slug ID (avoiding `others`). */
export function slugifyCategoryId(label: string, existingIds?: Iterable<string>): string {
  let base = label
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^\p{L}\p{M}\p{N}-]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  if (!base || base === OTHERS_CATEGORY_ID) {
    base = "category";
  }

  if (!existingIds) {
    return base;
  }

  const taken = new Set<string>();
  for (const id of existingIds) {
    taken.add(id.trim().toLowerCase());
  }

  if (!taken.has(base)) {
    return base;
  }

  let suffix = 2;
  while (taken.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

/** Matches a trimmed expense note against active category labels (exact, case-insensitive). */
export function findCategoryByNote(
  note: string,
  categories: ReadonlyArray<ExpenseCategoryDef>
): ExpenseCategoryDef | null {
  const trimmed = normalizeLabelWhitespace(note);
  if (!trimmed) {
    return null;
  }
  const needle = trimmed.toLowerCase();
  for (const cat of categories) {
    if (normalizeLabelWhitespace(cat.label).toLowerCase() === needle) {
      return cat;
    }
  }
  return null;
}

/**
 * Resolves the effective category for an expense without mutating files:
 * 1. Explicit non-"others" category ID if present in active categories
 * 2. Exact case-insensitive match of trimmed note against active category labels
 * 3. Fallback to "Others"
 */
export function resolveExpenseCategory(
  expense: Pick<ExpenseEntry, "category" | "note">,
  categories: ReadonlyArray<ExpenseCategoryDef>
): ExpenseCategoryDef {
  const others = categories.find((cat) => cat.id.toLowerCase() === OTHERS_CATEGORY_ID) ?? {
    ...OTHERS_FALLBACK
  };

  const explicitId = expense.category?.trim();
  if (explicitId && explicitId.toLowerCase() !== OTHERS_CATEGORY_ID) {
    const explicitKey = explicitId.toLowerCase();
    const active = categories.find((cat) => cat.id.toLowerCase() === explicitKey);
    if (active) {
      return active;
    }
  }

  const matched = findCategoryByNote(expense.note, categories);
  if (matched) {
    return matched;
  }

  return others;
}

/** Validates and inserts a new category right before the final "Others" entry. */
export function addExpenseCategory(
  categories: ReadonlyArray<ExpenseCategoryDef>,
  rawLabel: string
): { categories: ExpenseCategoryDef[]; added?: ExpenseCategoryDef; error?: string } {
  const normalized = normalizeExpenseCategories(categories);
  const label = normalizeLabelWhitespace(rawLabel);
  if (!label) {
    return { categories: normalized, error: "Enter a category name." };
  }

  const labelKey = label.toLowerCase();
  if (normalized.some((cat) => cat.label.toLowerCase() === labelKey)) {
    return { categories: normalized, error: "A category with this name already exists." };
  }

  const id = slugifyCategoryId(
    label,
    normalized.map((cat) => cat.id)
  );
  const added: ExpenseCategoryDef = { id, label };
  const withoutOthers = normalized.filter((cat) => cat.id.toLowerCase() !== OTHERS_CATEGORY_ID);
  const next = [...withoutOthers, added, { ...OTHERS_FALLBACK }];
  return { categories: next, added };
}

/** Deletes any category except "Others". */
export function deleteExpenseCategory(
  categories: ReadonlyArray<ExpenseCategoryDef>,
  id: string
): ExpenseCategoryDef[] {
  const normalized = normalizeExpenseCategories(categories);
  const target = id.trim().toLowerCase();
  if (!target || target === OTHERS_CATEGORY_ID) {
    return normalized;
  }
  return normalized.filter((cat) => cat.id.toLowerCase() !== target);
}

/** Returns true when `categories` exactly matches the built-in default order, IDs, and labels. */
export function areDefaultExpenseCategories(
  categories: ReadonlyArray<ExpenseCategoryDef>
): boolean {
  if (categories.length !== DEFAULT_EXPENSE_CATEGORIES.length) {
    return false;
  }
  for (let i = 0; i < DEFAULT_EXPENSE_CATEGORIES.length; i++) {
    const expected = DEFAULT_EXPENSE_CATEGORIES[i];
    const actual = categories[i];
    if (!expected || !actual || actual.id !== expected.id || actual.label !== expected.label) {
      return false;
    }
  }
  return true;
}

/** Returns true when `value` matches an active expense category ID (case-insensitive). */
export function isExpenseCategory(
  value: string,
  categories: ReadonlyArray<ExpenseCategoryDef> = DEFAULT_EXPENSE_CATEGORIES
): boolean {
  const needle = value.trim().toLowerCase();
  if (!needle) {
    return false;
  }
  return categories.some((cat) => cat.id.toLowerCase() === needle);
}

/** Returns the display label for an expense category ID, or null when unset/not found. */
export function getExpenseCategoryLabel(
  category: string | undefined,
  categories: ReadonlyArray<ExpenseCategoryDef> = DEFAULT_EXPENSE_CATEGORIES
): string | null {
  if (!category) {
    return null;
  }
  const needle = category.trim().toLowerCase();
  if (!needle) {
    return null;
  }
  const found = categories.find((cat) => cat.id.toLowerCase() === needle);
  return found ? found.label : null;
}

/** Aggregates expenses into integer minor-unit totals keyed by resolved category. */
export function aggregateExpensesByCategory(
  expenses: ReadonlyArray<Pick<ExpenseEntry, "amount" | "category" | "note">>,
  categories: ReadonlyArray<ExpenseCategoryDef>
): TreemapInput[] {
  const totals = new Map<string, { name: string; value: MinorUnits }>();
  for (const expense of expenses) {
    if (expense.amount <= 0) {
      continue;
    }
    const resolved = resolveExpenseCategory(expense, categories);
    const existing = totals.get(resolved.id);
    if (existing) {
      existing.value += expense.amount;
    } else {
      totals.set(resolved.id, { name: resolved.label, value: expense.amount });
    }
  }

  const out: TreemapInput[] = [];
  for (const [id, entry] of totals.entries()) {
    if (entry.value > 0) {
      out.push({ id, name: entry.name, value: entry.value });
    }
  }
  return out;
}
