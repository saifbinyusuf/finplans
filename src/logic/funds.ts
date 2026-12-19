import type {
  Fund,
  FundSummary,
  FundTransaction,
  FundsConfig,
  FundsOverviewSummary,
  MinorUnits
} from "../types";

/** Sorts fund transactions newest-first by `createdAt`, tie-breaking by `filePath`. */
export function sortFundTransactionsDesc(transactions: FundTransaction[]): FundTransaction[] {
  return [...transactions].sort((a, b) => {
    const timeCmp = b.createdAt.localeCompare(a.createdAt);
    if (timeCmp !== 0) {
      return timeCmp;
    }
    return b.filePath.localeCompare(a.filePath);
  });
}

/**
 * Returns the signed balance delta that `tx` contributes to `fundId`:
 * positive for inflows, negative for outflows, `0` if unrelated or self-transfer.
 */
export function getFundTransactionDelta(tx: FundTransaction, fundId: string): MinorUnits {
  if (tx.type === "fund_to_fund" && tx.fromFundId === tx.toFundId) {
    return 0;
  }

  switch (tx.type) {
    case "month_to_fund":
    case "deposit":
      return tx.toFundId === fundId ? tx.amount : 0;
    case "fund_to_month":
    case "withdraw":
      return tx.fromFundId === fundId ? -tx.amount : 0;
    case "fund_to_fund":
      if (tx.toFundId === fundId) {
        return tx.amount;
      }
      if (tx.fromFundId === fundId) {
        return -tx.amount;
      }
      return 0;
  }
}

/** Computes live balances and filtered histories for all active funds. */
export function computeFundsSummary(
  config: FundsConfig,
  transactions: FundTransaction[]
): FundsOverviewSummary {
  const sorted = sortFundTransactionsDesc(transactions);
  let totalBalance: MinorUnits = 0;

  const funds: FundSummary[] = config.funds.map((fund) => {
    const related: FundTransaction[] = [];
    let balance: MinorUnits = 0;

    for (const tx of sorted) {
      const delta = getFundTransactionDelta(tx, fund.id);
      if (delta !== 0) {
        related.push(tx);
        balance += delta;
      }
    }

    totalBalance += balance;

    return {
      fund,
      balance,
      transactionCount: related.length,
      transactions: related
    };
  });

  return { totalBalance, funds };
}

/** Filters `month_to_fund` / `fund_to_month` entries for a given `YYYY-MM`, newest-first. */
export function filterFundTransactionsForMonth(
  transactions: FundTransaction[],
  month: string
): FundTransaction[] {
  const matched = transactions.filter(
    (tx) =>
      (tx.type === "month_to_fund" || tx.type === "fund_to_month") &&
      tx.month === month
  );
  return sortFundTransactionsDesc(matched);
}

/** Enforces that a fund must have zero balance before deletion. */
export function canDeleteFund(
  summary: FundSummary
): { ok: true } | { ok: false; reason: string } {
  if (summary.balance !== 0) {
    return {
      ok: false,
      reason: "Move or withdraw the remaining balance before deleting this fund."
    };
  }
  return { ok: true };
}

/**
 * Checks whether deleting the transaction at `filePath` would push any active fund
 * that received funds from it below `0`.
 */
export function canDeleteFundTransaction(
  config: FundsConfig,
  transactions: FundTransaction[],
  filePath: string
): { ok: true } | { ok: false; fundName: string; resultingBalance: MinorUnits } {
  const target = transactions.find((tx) => tx.filePath === filePath);
  if (!target) {
    return { ok: true };
  }

  const remainingTransactions = transactions.filter((tx) => tx.filePath !== filePath);
  const nextOverview = computeFundsSummary(config, remainingTransactions);

  for (const fundSummary of nextOverview.funds) {
    const delta = getFundTransactionDelta(target, fundSummary.fund.id);
    if (delta > 0 && fundSummary.balance < 0) {
      return {
        ok: false,
        fundName: fundSummary.fund.name,
        resultingBalance: fundSummary.balance
      };
    }
  }

  return { ok: true };
}

/** Resolves a fund's live name if still active, falling back to its stored snapshot. */
export function resolveFundDisplayName(
  fundId: string | undefined,
  snapshotName: string | undefined,
  fundsById: Map<string, Fund>
): string {
  if (fundId) {
    const active = fundsById.get(fundId);
    if (active) {
      return active.name;
    }
  }
  if (snapshotName && snapshotName.trim()) {
    return snapshotName.trim();
  }
  return "Deleted fund";
}

/** Picks the default month when moving money from a fund to a month. */
export function getDefaultFundTargetMonth(
  existingMonths: string[],
  currentMonth: string
): string | null {
  if (existingMonths.includes(currentMonth)) {
    return currentMonth;
  }
  return existingMonths[0] ?? null;
}
