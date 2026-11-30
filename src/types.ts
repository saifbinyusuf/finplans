/** Integer minor units (1 major unit = 100 minor units). */
export type MinorUnits = number;

export interface FinPlansSettings {
  rootFolder: string;
  currencySymbol: string;
}

export const DEFAULT_SETTINGS: FinPlansSettings = {
  rootFolder: "FinPlans",
  currencySymbol: "৳"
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
