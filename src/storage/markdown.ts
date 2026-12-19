import { formatLocalDateTime } from "../logic/budget";
import { getExpenseCategoryLabel } from "../logic/categories";
import { formatMoney, fromMinorUnits, toMinorUnits } from "../logic/money";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  type ExpenseCategoryDef,
  type ExpenseEntry,
  type ExtraIncome,
  type Fund,
  type FundTransaction,
  type FundTransactionType,
  type FundsConfig,
  type MinorUnits,
  type MoneyFormatOptions,
  type MonthlyPlan,
  type Pocket,
  type RecurringConfig,
  type RecurringPocketTemplate,
  type TimeFormat
} from "../types";

function yamlQuote(value: string): string {
  return JSON.stringify(value);
}

function parseYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith("\"") && trimmed.endsWith("\"")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === "string") {
        return parsed;
      }
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function parseYamlNumber(raw: string, fallback = 0): number {
  const cleaned = parseYamlScalar(raw);
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : fallback;
}

function parseYamlBoolean(raw: string, fallback = false): boolean {
  const cleaned = parseYamlScalar(raw).toLowerCase();
  if (cleaned === "true") {
    return true;
  }
  if (cleaned === "false") {
    return false;
  }
  return fallback;
}

function parseYamlMinorUnits(raw: string, fallback: MinorUnits = 0): MinorUnits {
  const major = parseYamlNumber(raw, Number.NaN);
  if (!Number.isFinite(major)) {
    return fallback;
  }
  return toMinorUnits(major);
}

/** Extracts the raw YAML frontmatter block between leading `---` fences. */
export function extractFrontmatter(content: string): string | null {
  const normalized = content.replace(/\r\n/g, "\n");
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
  if (!match) {
    // Handle empty frontmatter `---\n---`
    if (/^---\n---(?:\n|$)/.test(normalized)) {
      return "";
    }
    return null;
  }
  return match[1] ?? "";
}

interface YamlTopMap {
  scalars: Record<string, string>;
  lists: Record<string, Array<Record<string, string>>>;
}

/**
 * Parses our constrained frontmatter subset:
 * top-level `key: value` scalars and top-level `key:` lists of flat key-value objects.
 */
function parseStructuredFrontmatter(yaml: string): YamlTopMap {
  const scalars: Record<string, string> = {};
  const lists: Record<string, Array<Record<string, string>>> = {};

  const lines = yaml.split("\n");
  let currentListKey: string | null = null;
  let currentItem: Record<string, string> | null = null;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) {
      continue;
    }

    // Top-level key (no leading indentation)
    const topMatch = /^([a-zA-Z0-9_]+):(.*)$/.exec(line);
    if (topMatch) {
      const key = topMatch[1] ?? "";
      const rest = (topMatch[2] ?? "").trim();
      currentItem = null;

      if (rest === "" || rest === "[]") {
        currentListKey = key;
        if (!lists[key]) {
          lists[key] = [];
        }
      } else {
        currentListKey = null;
        scalars[key] = rest;
      }
      continue;
    }

    // List item start: `  - key: value` or `- key: value`
    const itemStartMatch = /^\s*-\s+([a-zA-Z0-9_]+):(.*)$/.exec(line);
    if (itemStartMatch && currentListKey) {
      const itemKey = itemStartMatch[1] ?? "";
      const itemVal = (itemStartMatch[2] ?? "").trim();
      currentItem = { [itemKey]: itemVal };
      lists[currentListKey]?.push(currentItem);
      continue;
    }

    // List item continuation property: `    key: value`
    const itemPropMatch = /^\s+([a-zA-Z0-9_]+):(.*)$/.exec(line);
    if (itemPropMatch && currentListKey && currentItem) {
      const propKey = itemPropMatch[1] ?? "";
      const propVal = (itemPropMatch[2] ?? "").trim();
      currentItem[propKey] = propVal;
    }
  }

  return { scalars, lists };
}

/** Serializes `recurring.md` with YAML frontmatter + concise readable Markdown body. */
export function serializeRecurringMarkdown(
  config: RecurringConfig,
  moneyFormat: string | MoneyFormatOptions
): string {
  const lines: string[] = [
    "---",
    `default_income: ${fromMinorUnits(config.defaultIncome)}`
  ];

  if (config.pockets.length === 0) {
    lines.push("pockets: []");
  } else {
    lines.push("pockets:");
    for (const pocket of config.pockets) {
      lines.push(`  - id: ${yamlQuote(pocket.id)}`);
      lines.push(`    name: ${yamlQuote(pocket.name)}`);
      lines.push(`    amount: ${fromMinorUnits(pocket.amount)}`);
    }
  }

  lines.push("---", "");
  lines.push("# Recurring budget templates", "");
  lines.push(`Default monthly income: ${formatMoney(config.defaultIncome, moneyFormat)}`, "");

  if (config.pockets.length === 0) {
    lines.push("No recurring pockets configured.");
  } else {
    for (const pocket of config.pockets) {
      lines.push(`- ${pocket.name}: ${formatMoney(pocket.amount, moneyFormat)}`);
    }
  }

  lines.push("");
  return lines.join("\n");
}

/** Parses `recurring.md` from YAML frontmatter. */
export function parseRecurringMarkdown(content: string): RecurringConfig {
  const fm = extractFrontmatter(content);
  if (fm === null) {
    return { defaultIncome: 0, pockets: [] };
  }

  const parsed = parseStructuredFrontmatter(fm);
  const defaultIncome = parsed.scalars.default_income !== undefined
    ? parseYamlMinorUnits(parsed.scalars.default_income, 0)
    : 0;

  const pockets: RecurringPocketTemplate[] = [];
  for (const rawItem of parsed.lists.pockets ?? []) {
    const id = parseYamlScalar(rawItem.id ?? "");
    const name = parseYamlScalar(rawItem.name ?? "");
    const amount = parseYamlMinorUnits(rawItem.amount ?? "0", 0);
    if (id && name) {
      pockets.push({ id, name, amount });
    }
  }

  return { defaultIncome, pockets };
}

/** Serializes `YYYY-MM/plan.md` with YAML frontmatter + readable Markdown summary. */
export function serializePlanMarkdown(
  plan: MonthlyPlan,
  moneyFormat: string | MoneyFormatOptions
): string {
  const lines: string[] = [
    "---",
    `month: ${yamlQuote(plan.month)}`,
    `base_income: ${fromMinorUnits(plan.baseIncome)}`
  ];

  if (plan.extraIncomes.length === 0) {
    lines.push("extra_incomes: []");
  } else {
    lines.push("extra_incomes:");
    for (const extra of plan.extraIncomes) {
      lines.push(`  - id: ${yamlQuote(extra.id)}`);
      lines.push(`    amount: ${fromMinorUnits(extra.amount)}`);
      lines.push(`    note: ${yamlQuote(extra.note)}`);
      lines.push(`    created_at: ${yamlQuote(extra.createdAt)}`);
    }
  }

  if (plan.pockets.length === 0) {
    lines.push("pockets: []");
  } else {
    lines.push("pockets:");
    for (const pocket of plan.pockets) {
      lines.push(`  - id: ${yamlQuote(pocket.id)}`);
      lines.push(`    name: ${yamlQuote(pocket.name)}`);
      lines.push(`    amount: ${fromMinorUnits(pocket.amount)}`);
      lines.push(`    is_recurring: ${pocket.isRecurring ? "true" : "false"}`);
    }
  }

  lines.push("---", "");
  lines.push(`# FinPlans — ${plan.month}`, "");
  lines.push(`- Base income: ${formatMoney(plan.baseIncome, moneyFormat)}`);

  let extraTotal = 0;
  for (const item of plan.extraIncomes) {
    extraTotal += item.amount;
  }
  lines.push(`- Extra income: ${formatMoney(extraTotal, moneyFormat)}`);
  lines.push(`- Allocated pockets: ${plan.pockets.length}`, "");

  if (plan.pockets.length > 0) {
    lines.push("## Pockets", "");
    for (const pocket of plan.pockets) {
      const tag = pocket.isRecurring ? " _(recurring)_" : "";
      lines.push(`- ${pocket.name}: ${formatMoney(pocket.amount, moneyFormat)}${tag}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

/** Parses `YYYY-MM/plan.md` from YAML frontmatter. */
export function parsePlanMarkdown(content: string, fallbackMonth: string): MonthlyPlan {
  const fm = extractFrontmatter(content);
  if (fm === null) {
    return {
      month: fallbackMonth,
      baseIncome: 0,
      extraIncomes: [],
      pockets: []
    };
  }

  const parsed = parseStructuredFrontmatter(fm);
  const month = parsed.scalars.month !== undefined
    ? parseYamlScalar(parsed.scalars.month) || fallbackMonth
    : fallbackMonth;

  const baseIncome = parsed.scalars.base_income !== undefined
    ? parseYamlMinorUnits(parsed.scalars.base_income, 0)
    : 0;

  const extraIncomes: ExtraIncome[] = [];
  for (const rawItem of parsed.lists.extra_incomes ?? []) {
    const id = parseYamlScalar(rawItem.id ?? "");
    const amount = parseYamlMinorUnits(rawItem.amount ?? "0", 0);
    const note = parseYamlScalar(rawItem.note ?? "");
    const createdAt = parseYamlScalar(rawItem.created_at ?? "");
    if (id) {
      extraIncomes.push({ id, amount, note, createdAt });
    }
  }

  const pockets: Pocket[] = [];
  for (const rawItem of parsed.lists.pockets ?? []) {
    const id = parseYamlScalar(rawItem.id ?? "");
    const name = parseYamlScalar(rawItem.name ?? "");
    const amount = parseYamlMinorUnits(rawItem.amount ?? "0", 0);
    const isRecurring = parseYamlBoolean(rawItem.is_recurring ?? "false", false);
    if (id && name) {
      pockets.push({ id, name, amount, isRecurring });
    }
  }

  return { month, baseIncome, extraIncomes, pockets };
}

/** Serializes an individual expense note (`YYYY-MM/expenses/*.md`). */
export function serializeExpenseMarkdown(
  expense: Omit<ExpenseEntry, "filePath">,
  pocketName: string,
  moneyFormat: string | MoneyFormatOptions,
  timeFormat: TimeFormat = "12h",
  categories: ReadonlyArray<ExpenseCategoryDef> = DEFAULT_EXPENSE_CATEGORIES
): string {
  const trimmedCategory = expense.category?.trim() || "";
  const lines: string[] = [
    "---",
    `pocket_id: ${yamlQuote(expense.pocketId)}`,
    `amount: ${fromMinorUnits(expense.amount)}`
  ];

  if (trimmedCategory) {
    lines.push(`category: ${yamlQuote(trimmedCategory)}`);
  }

  lines.push(
    `note: ${yamlQuote(expense.note)}`,
    `created_at: ${yamlQuote(expense.createdAt)}`,
    "---",
    "",
    `# Expense — ${formatMoney(expense.amount, moneyFormat)}`,
    "",
    `- Pocket: ${pocketName}`
  );

  const categoryLabel = trimmedCategory
    ? getExpenseCategoryLabel(trimmedCategory, categories) ?? trimmedCategory
    : null;
  if (categoryLabel) {
    lines.push(`- Category: ${categoryLabel}`);
  }

  if (expense.note.trim()) {
    lines.push(`- Note: ${expense.note.trim()}`);
  }
  lines.push(`- Recorded: ${formatLocalDateTime(expense.createdAt, timeFormat)}`, "");

  return lines.join("\n");
}

/** Parses an individual expense note from YAML frontmatter. */
export function parseExpenseMarkdown(
  content: string,
  filePath: string
): ExpenseEntry | null {
  const fm = extractFrontmatter(content);
  if (fm === null) {
    return null;
  }

  const parsed = parseStructuredFrontmatter(fm);
  const pocketId = parsed.scalars.pocket_id !== undefined
    ? parseYamlScalar(parsed.scalars.pocket_id)
    : "";

  if (!pocketId || parsed.scalars.amount === undefined) {
    return null;
  }

  const amount = parseYamlMinorUnits(parsed.scalars.amount, Number.NaN);
  if (Number.isNaN(amount)) {
    return null;
  }

  const note = parsed.scalars.note !== undefined
    ? parseYamlScalar(parsed.scalars.note)
    : "";
  const createdAt = parsed.scalars.created_at !== undefined
    ? parseYamlScalar(parsed.scalars.created_at)
    : "";

  const rawCategory = parsed.scalars.category !== undefined
    ? parseYamlScalar(parsed.scalars.category)
    : "";
  const category = rawCategory.trim() || undefined;

  const entry: ExpenseEntry = {
    filePath,
    pocketId,
    amount,
    note,
    createdAt
  };
  if (category) {
    entry.category = category;
  }

  return entry;
}

/** Builds a collision-resistant local timestamp filename: `YYYY-MM-DD-HHmmss-<4charId>.md`. */
export function buildExpenseFilename(createdAt: Date, random4: string): string {
  const yyyy = String(createdAt.getFullYear());
  const mm = String(createdAt.getMonth() + 1).padStart(2, "0");
  const dd = String(createdAt.getDate()).padStart(2, "0");
  const hh = String(createdAt.getHours()).padStart(2, "0");
  const min = String(createdAt.getMinutes()).padStart(2, "0");
  const ss = String(createdAt.getSeconds()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}-${hh}${min}${ss}-${random4}.md`;
}

/** Builds a collision-resistant local timestamp filename for a fund transaction note. */
export function buildFundTransactionFilename(createdAt: Date, random4: string): string {
  return buildExpenseFilename(createdAt, random4);
}

const VALID_FUND_TX_TYPES = new Set<string>([
  "month_to_fund",
  "fund_to_month",
  "fund_to_fund",
  "deposit",
  "withdraw"
]);

function isFundTransactionType(value: string): value is FundTransactionType {
  return VALID_FUND_TX_TYPES.has(value);
}

/** Serializes `funds/funds.md` with YAML frontmatter + readable Markdown body. */
export function serializeFundsMarkdown(
  config: FundsConfig,
  moneyFormat: string | MoneyFormatOptions
): string {
  const lines: string[] = ["---"];

  if (config.funds.length === 0) {
    lines.push("funds: []");
  } else {
    lines.push("funds:");
    for (const fund of config.funds) {
      lines.push(`  - id: ${yamlQuote(fund.id)}`);
      lines.push(`    name: ${yamlQuote(fund.name)}`);
      if (fund.target !== undefined && fund.target > 0) {
        lines.push(`    target: ${fromMinorUnits(fund.target)}`);
      }
    }
  }

  lines.push("---", "");
  lines.push("# Funds", "");

  if (config.funds.length === 0) {
    lines.push("No funds configured.");
  } else {
    for (const fund of config.funds) {
      if (fund.target !== undefined && fund.target > 0) {
        lines.push(`- ${fund.name} (target: ${formatMoney(fund.target, moneyFormat)})`);
      } else {
        lines.push(`- ${fund.name}`);
      }
    }
  }

  lines.push("");
  return lines.join("\n");
}

/** Parses `funds/funds.md` from YAML frontmatter. */
export function parseFundsMarkdown(content: string): FundsConfig {
  const fm = extractFrontmatter(content);
  if (fm === null) {
    return { funds: [] };
  }

  const parsed = parseStructuredFrontmatter(fm);
  const funds: Fund[] = [];

  for (const rawItem of parsed.lists.funds ?? []) {
    const id = parseYamlScalar(rawItem.id ?? "");
    const name = parseYamlScalar(rawItem.name ?? "");
    if (!id || !name) {
      continue;
    }

    const fund: Fund = { id, name };
    if (rawItem.target !== undefined) {
      const target = parseYamlMinorUnits(rawItem.target, 0);
      if (target > 0) {
        fund.target = target;
      }
    }
    funds.push(fund);
  }

  return { funds };
}

/** Serializes an individual fund transaction note (`funds/transactions/*.md`). */
export function serializeFundTransactionMarkdown(
  tx: Omit<FundTransaction, "filePath">,
  moneyFormat: string | MoneyFormatOptions,
  timeFormat: TimeFormat = "12h"
): string {
  const lines: string[] = [
    "---",
    `type: ${yamlQuote(tx.type)}`,
    `amount: ${fromMinorUnits(tx.amount)}`
  ];

  if (tx.fromFundId) {
    lines.push(`from_fund_id: ${yamlQuote(tx.fromFundId)}`);
  }
  if (tx.fromFundName) {
    lines.push(`from_fund_name: ${yamlQuote(tx.fromFundName)}`);
  }
  if (tx.toFundId) {
    lines.push(`to_fund_id: ${yamlQuote(tx.toFundId)}`);
  }
  if (tx.toFundName) {
    lines.push(`to_fund_name: ${yamlQuote(tx.toFundName)}`);
  }
  if (tx.month) {
    lines.push(`month: ${yamlQuote(tx.month)}`);
  }

  lines.push(`note: ${yamlQuote(tx.note)}`);
  lines.push(`created_at: ${yamlQuote(tx.createdAt)}`);
  lines.push("---", "");

  const formattedAmount = formatMoney(tx.amount, moneyFormat);
  if (tx.type === "deposit") {
    lines.push(`# Fund deposit — ${formattedAmount}`, "");
    lines.push("- Type: Deposit");
    lines.push(`- To: ${tx.toFundName ?? tx.toFundId ?? "Fund"}`);
  } else if (tx.type === "withdraw") {
    lines.push(`# Fund withdrawal — ${formattedAmount}`, "");
    lines.push("- Type: Withdrawal");
    lines.push(`- From: ${tx.fromFundName ?? tx.fromFundId ?? "Fund"}`);
  } else if (tx.type === "month_to_fund") {
    lines.push(`# Fund transfer — ${formattedAmount}`, "");
    lines.push("- Type: Month to fund");
    lines.push(`- From: ${tx.month ?? "Month"}`);
    lines.push(`- To: ${tx.toFundName ?? tx.toFundId ?? "Fund"}`);
  } else if (tx.type === "fund_to_month") {
    lines.push(`# Fund transfer — ${formattedAmount}`, "");
    lines.push("- Type: Fund to month");
    lines.push(`- From: ${tx.fromFundName ?? tx.fromFundId ?? "Fund"}`);
    lines.push(`- To: ${tx.month ?? "Month"}`);
  } else {
    lines.push(`# Fund transfer — ${formattedAmount}`, "");
    lines.push("- Type: Fund to fund");
    lines.push(`- From: ${tx.fromFundName ?? tx.fromFundId ?? "Fund"}`);
    lines.push(`- To: ${tx.toFundName ?? tx.toFundId ?? "Fund"}`);
  }

  if (tx.note.trim()) {
    lines.push(`- Note: ${tx.note.trim()}`);
  }
  lines.push(`- Recorded: ${formatLocalDateTime(tx.createdAt, timeFormat)}`, "");

  return lines.join("\n");
}

/** Parses an individual fund transaction note from YAML frontmatter. */
export function parseFundTransactionMarkdown(
  content: string,
  filePath: string
): FundTransaction | null {
  const fm = extractFrontmatter(content);
  if (fm === null) {
    return null;
  }

  const parsed = parseStructuredFrontmatter(fm);
  const rawType = parsed.scalars.type !== undefined
    ? parseYamlScalar(parsed.scalars.type)
    : "";
  if (!isFundTransactionType(rawType) || parsed.scalars.amount === undefined) {
    return null;
  }

  const amount = parseYamlMinorUnits(parsed.scalars.amount, Number.NaN);
  if (Number.isNaN(amount) || amount <= 0) {
    return null;
  }

  const fromFundId = parsed.scalars.from_fund_id !== undefined
    ? parseYamlScalar(parsed.scalars.from_fund_id) || undefined
    : undefined;
  const fromFundName = parsed.scalars.from_fund_name !== undefined
    ? parseYamlScalar(parsed.scalars.from_fund_name) || undefined
    : undefined;
  const toFundId = parsed.scalars.to_fund_id !== undefined
    ? parseYamlScalar(parsed.scalars.to_fund_id) || undefined
    : undefined;
  const toFundName = parsed.scalars.to_fund_name !== undefined
    ? parseYamlScalar(parsed.scalars.to_fund_name) || undefined
    : undefined;
  const month = parsed.scalars.month !== undefined
    ? parseYamlScalar(parsed.scalars.month) || undefined
    : undefined;
  const note = parsed.scalars.note !== undefined
    ? parseYamlScalar(parsed.scalars.note)
    : "";
  const createdAt = parsed.scalars.created_at !== undefined
    ? parseYamlScalar(parsed.scalars.created_at)
    : "";

  if (rawType === "month_to_fund" && (!month || !toFundId)) {
    return null;
  }
  if (rawType === "fund_to_month" && (!month || !fromFundId)) {
    return null;
  }
  if (rawType === "fund_to_fund" && (!fromFundId || !toFundId || fromFundId === toFundId)) {
    return null;
  }
  if (rawType === "deposit" && !toFundId) {
    return null;
  }
  if (rawType === "withdraw" && !fromFundId) {
    return null;
  }

  const tx: FundTransaction = {
    filePath,
    type: rawType,
    amount,
    note,
    createdAt
  };
  if (fromFundId) {
    tx.fromFundId = fromFundId;
  }
  if (fromFundName) {
    tx.fromFundName = fromFundName;
  }
  if (toFundId) {
    tx.toFundId = toFundId;
  }
  if (toFundName) {
    tx.toFundName = toFundName;
  }
  if (month) {
    tx.month = month;
  }

  return tx;
}
