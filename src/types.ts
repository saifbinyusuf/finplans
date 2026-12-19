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

export const EXPENSE_CATEGORIES = [
  { id: "groceries", label: "Groceries" },
  { id: "eat-outs", label: "Eat-outs" },
  { id: "transport", label: "Transport" },
  { id: "medical", label: "Medical" },
  { id: "sadaqah", label: "Sadaqah" },
  { id: "others", label: "Others" }
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["id"];

export interface ExpenseEntry {
  filePath: string;
  pocketId: string;
  amount: MinorUnits;
  category?: ExpenseCategory;
  note: string;
  createdAt: string;
}

export interface MonthExpenseItem extends ExpenseEntry {
  pocketName: string;
}

export interface Fund {
  id: string;
  name: string;
  target?: MinorUnits;
}

export interface FundsConfig {
  funds: Fund[];
}

export type FundTransactionType =
  | "month_to_fund"
  | "fund_to_month"
  | "fund_to_fund"
  | "deposit"
  | "withdraw";

export interface FundTransaction {
  filePath: string;
  type: FundTransactionType;
  amount: MinorUnits;
  fromFundId?: string;
  fromFundName?: string;
  toFundId?: string;
  toFundName?: string;
  month?: string;
  note: string;
  createdAt: string;
}

export interface FundSummary {
  fund: Fund;
  balance: MinorUnits;
  transactionCount: number;
  transactions: FundTransaction[];
}

export interface FundsOverviewSummary {
  totalBalance: MinorUnits;
  funds: FundSummary[];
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
  fundTransfersIn: MinorUnits;
  fundTransfersOut: MinorUnits;
  fundTransfersNet: MinorUnits;
  fundTransactions: FundTransaction[];
  totalIncome: MinorUnits;
  totalAllocated: MinorUnits;
  totalSpent: MinorUnits;
  unallocated: MinorUnits;
  totalRemaining: MinorUnits;
  pockets: PocketSummary[];
}
