import { describe, expect, it } from "vitest";
import {
  canDeleteFund,
  canDeleteFundTransaction,
  computeFundsSummary,
  filterFundTransactionsForMonth,
  getDefaultFundTargetMonth,
  getFundTransactionDelta,
  resolveFundDisplayName
} from "../src/logic/funds";
import type { Fund, FundTransaction, FundsConfig } from "../src/types";

const config: FundsConfig = {
  funds: [
    { id: "fnd_home", name: "New Home", target: 10000000 },
    { id: "fnd_emer", name: "Emergency" }
  ]
};

describe("getFundTransactionDelta", () => {
  it("computes signed deltas per type and ignores self-transfers", () => {
    const base = { amount: 50000, note: "", createdAt: "2026-12-01T10:00:00.000Z" };

    expect(
      getFundTransactionDelta(
        { filePath: "1.md", type: "deposit", toFundId: "fnd_home", ...base },
        "fnd_home"
      )
    ).toBe(50000);
    expect(
      getFundTransactionDelta(
        { filePath: "2.md", type: "withdraw", fromFundId: "fnd_home", ...base },
        "fnd_home"
      )
    ).toBe(-50000);
    expect(
      getFundTransactionDelta(
        {
          filePath: "3.md",
          type: "month_to_fund",
          month: "2026-12",
          toFundId: "fnd_home",
          ...base
        },
        "fnd_home"
      )
    ).toBe(50000);
    expect(
      getFundTransactionDelta(
        {
          filePath: "4.md",
          type: "fund_to_month",
          month: "2026-12",
          fromFundId: "fnd_home",
          ...base
        },
        "fnd_home"
      )
    ).toBe(-50000);

    const f2f: FundTransaction = {
      filePath: "5.md",
      type: "fund_to_fund",
      fromFundId: "fnd_home",
      toFundId: "fnd_emer",
      ...base
    };
    expect(getFundTransactionDelta(f2f, "fnd_home")).toBe(-50000);
    expect(getFundTransactionDelta(f2f, "fnd_emer")).toBe(50000);

    const selfTx: FundTransaction = {
      filePath: "6.md",
      type: "fund_to_fund",
      fromFundId: "fnd_home",
      toFundId: "fnd_home",
      ...base
    };
    expect(getFundTransactionDelta(selfTx, "fnd_home")).toBe(0);
  });
});

describe("computeFundsSummary and filterFundTransactionsForMonth", () => {
  const transactions: FundTransaction[] = [
    {
      filePath: "tx1.md",
      type: "deposit",
      amount: 1000000,
      toFundId: "fnd_home",
      toFundName: "New Home",
      note: "Opening",
      createdAt: "2026-11-01T10:00:00.000Z"
    },
    {
      filePath: "tx2.md",
      type: "month_to_fund",
      amount: 500000,
      month: "2026-12",
      toFundId: "fnd_home",
      toFundName: "New Home",
      note: "Dec savings",
      createdAt: "2026-12-05T10:00:00.000Z"
    },
    {
      filePath: "tx3.md",
      type: "fund_to_fund",
      amount: 300000,
      fromFundId: "fnd_home",
      fromFundName: "New Home",
      toFundId: "fnd_emer",
      toFundName: "Emergency",
      note: "Buffer",
      createdAt: "2026-12-08T10:00:00.000Z"
    },
    {
      filePath: "tx4.md",
      type: "fund_to_month",
      amount: 100000,
      month: "2026-12",
      fromFundId: "fnd_emer",
      fromFundName: "Emergency",
      note: "Cover repair",
      createdAt: "2026-12-10T10:00:00.000Z"
    },
    {
      filePath: "tx5.md",
      type: "withdraw",
      amount: 200000,
      fromFundId: "fnd_home",
      fromFundName: "New Home",
      note: "Deposit fee",
      createdAt: "2026-12-12T10:00:00.000Z"
    },
    {
      filePath: "tx6.md",
      type: "month_to_fund",
      amount: 400000,
      month: "2026-11",
      toFundId: "fnd_deleted",
      toFundName: "Old Trip",
      note: "Legacy",
      createdAt: "2026-11-15T10:00:00.000Z"
    }
  ];

  it("computes live balances, newest-first history, and totalBalance across active funds only", () => {
    const overview = computeFundsSummary(config, transactions);
    // Home: 1,000,000 + 500,000 - 300,000 - 200,000 = 1,000,000
    // Emergency: 300,000 - 100,000 = 200,000
    expect(overview.totalBalance).toBe(1200000);
    expect(overview.funds[0]?.balance).toBe(1000000);
    expect(overview.funds[0]?.transactionCount).toBe(4);
    expect(overview.funds[0]?.transactions[0]?.filePath).toBe("tx5.md");
    expect(overview.funds[1]?.balance).toBe(200000);
    expect(overview.funds[1]?.transactionCount).toBe(2);
    expect(overview.funds[1]?.transactions[0]?.filePath).toBe("tx4.md");
  });

  it("filters only month_to_fund and fund_to_month for the target month", () => {
    const dec = filterFundTransactionsForMonth(transactions, "2026-12");
    expect(dec.map((t) => t.filePath)).toEqual(["tx4.md", "tx2.md"]);
  });
});

describe("fund deletion guardrails", () => {
  it("requires zero balance to delete a fund", () => {
    expect(
      canDeleteFund({
        fund: { id: "fnd_a", name: "A" },
        balance: 0,
        transactionCount: 2,
        transactions: []
      }).ok
    ).toBe(true);

    const blocked = canDeleteFund({
      fund: { id: "fnd_a", name: "A" },
      balance: 100,
      transactionCount: 1,
      transactions: []
    });
    expect(blocked.ok).toBe(false);
  });

  it("blocks deleting an inflow when an active fund would drop below zero (including multi-hop)", () => {
    const multiHop: FundTransaction[] = [
      {
        filePath: "m2a.md",
        type: "month_to_fund",
        amount: 500000,
        month: "2026-12",
        toFundId: "fnd_home",
        toFundName: "New Home",
        note: "",
        createdAt: "2026-12-01T10:00:00.000Z"
      },
      {
        filePath: "a2b.md",
        type: "fund_to_fund",
        amount: 400000,
        fromFundId: "fnd_home",
        fromFundName: "New Home",
        toFundId: "fnd_emer",
        toFundName: "Emergency",
        note: "",
        createdAt: "2026-12-02T10:00:00.000Z"
      },
      {
        filePath: "b_out.md",
        type: "withdraw",
        amount: 350000,
        fromFundId: "fnd_emer",
        fromFundName: "Emergency",
        note: "",
        createdAt: "2026-12-03T10:00:00.000Z"
      }
    ];

    // Deleting m2a would make New Home = -400,000
    const blockA = canDeleteFundTransaction(config, multiHop, "m2a.md");
    expect(blockA.ok).toBe(false);
    if (!blockA.ok) {
      expect(blockA.fundName).toBe("New Home");
      expect(blockA.resultingBalance).toBe(-400000);
    }

    // Deleting a2b would make Emergency = -350,000
    const blockB = canDeleteFundTransaction(config, multiHop, "a2b.md");
    expect(blockB.ok).toBe(false);
    if (!blockB.ok) {
      expect(blockB.fundName).toBe("Emergency");
      expect(blockB.resultingBalance).toBe(-350000);
    }

    // Deleting withdrawal is always safe
    expect(canDeleteFundTransaction(config, multiHop, "b_out.md").ok).toBe(true);

    // Deleting transaction referencing only a deleted fund is allowed
    const deletedOnly: FundTransaction[] = [
      {
        filePath: "old.md",
        type: "month_to_fund",
        amount: 200000,
        month: "2026-10",
        toFundId: "fnd_gone",
        toFundName: "Gone",
        note: "",
        createdAt: "2026-10-01T10:00:00.000Z"
      }
    ];
    expect(canDeleteFundTransaction(config, deletedOnly, "old.md").ok).toBe(true);
  });
});

describe("resolveFundDisplayName and getDefaultFundTargetMonth", () => {
  it("prefers live renamed fund name, falls back to snapshot, then Deleted fund", () => {
    const map = new Map<string, Fund>([["fnd_1", { id: "fnd_1", name: "Renamed Home" }]]);
    expect(resolveFundDisplayName("fnd_1", "Old Home", map)).toBe("Renamed Home");
    expect(resolveFundDisplayName("fnd_deleted", "Saved Trip", map)).toBe("Saved Trip");
    expect(resolveFundDisplayName("fnd_deleted", undefined, map)).toBe("Deleted fund");
  });

  it("picks current month when available, otherwise newest existing month or null", () => {
    expect(getDefaultFundTargetMonth(["2027-01", "2026-12", "2026-11"], "2026-12")).toBe("2026-12");
    expect(getDefaultFundTargetMonth(["2026-11", "2026-10"], "2026-12")).toBe("2026-11");
    expect(getDefaultFundTargetMonth([], "2026-12")).toBeNull();
  });
});
