/** Integer minor units (1 major unit = 100 minor units). */
export type MinorUnits = number;

export type CurrencyPosition = "prefix" | "suffix";
export type NumberGrouping = "standard" | "south-asian" | "none";
export type DecimalDisplay = "auto" | "always" | "none";
export type TimeFormat = "12h" | "24h";

export interface MoneyFormatOptions {
  currencySymbol: string;
  currencyPosition: CurrencyPosition;
  numberGrouping: NumberGrouping;
  decimalDisplay: DecimalDisplay;
  compact?: boolean;
}

export interface FinPlansSettings {
  rootFolder: string;
  currencySymbol: string;
  currencyPosition: CurrencyPosition;
  numberGrouping: NumberGrouping;
  decimalDisplay: DecimalDisplay;
  compactNumbers: boolean;
  fadeEmptyPockets: boolean;
  showProgressBars: boolean;
  timeFormat: TimeFormat;
}

export const DEFAULT_SETTINGS: FinPlansSettings = {
  rootFolder: "FinPlans",
  currencySymbol: "৳",
  currencyPosition: "prefix",
  numberGrouping: "standard",
  decimalDisplay: "auto",
  compactNumbers: false,
  fadeEmptyPockets: true,
  showProgressBars: true,
  timeFormat: "12h"
};

export interface RecurringPocketTemplate {
  id: string;
  name: string;
  amount: MinorUnits;
}

export interface RecurringConfig {
  defaultIncome: MinorUnits;
  pockets: RecurringPocketTemplate[];
}

export interface ExtraIncome {
  id: string;
  amount: MinorUnits;
  note: string;
  createdAt: string;
}

export interface Pocket {
  id: string;
  name: string;
  amount: MinorUnits;
  isRecurring: boolean;
}

export interface MonthlyPlan {
  month: string;
  baseIncome: MinorUnits;
  extraIncomes: ExtraIncome[];
  pockets: Pocket[];
}

export interface ExpenseEntry {
  filePath: string;
  pocketId: string;
  amount: MinorUnits;
  note: string;
  createdAt: string;
}

export interface PocketSummary {
  pocket: Pocket;
  spent: MinorUnits;
  remaining: MinorUnits;
  expenseCount: number;
  expenses: ExpenseEntry[];
}

export interface MonthBudgetSummary {
  month: string;
  baseIncome: MinorUnits;
  extraIncomeTotal: MinorUnits;
  totalIncome: MinorUnits;
  totalAllocated: MinorUnits;
  totalSpent: MinorUnits;
  unallocated: MinorUnits;
  totalRemaining: MinorUnits;
  pockets: PocketSummary[];
}
