import { describe, expect, it } from "vitest";
import {
  buildMonthKey,
  classifyMonth,
  computeMonthSummary,
  computeSpendProgress,
  createInitialPlanFromRecurring,
  filterMonthExpenses,
  filterPocketSummaries,
  formatLocalDateTime,
  formatMonthLabel,
  getAdjacentMonthKeys,
  getAllMonthExpensesSorted,
  getCurrentMonthKey,
  getDefaultNewMonthKey,
  getExpenseCategoryLabel,
  getNextMonthKey,
  isExpenseCategory,
  isValidMonthKey,
  mergeMissingRecurringPockets,
  movePocketBudgetInPlan,
  orderPocketSummaries,
  parseMonthKey,
  syncPlanRecurringFlags
} from "../src/logic/budget";
import { DEFAULT_EXPENSE_CATEGORIES, type ExpenseEntry, type FundTransaction, type MonthExpenseItem, type MonthlyPlan, type RecurringConfig } from "../src/types";

describe("month key helpers", () => {
  it("validates and formats YYYY-MM keys", () => {
    expect(isValidMonthKey("2026-11")).toBe(true);
    expect(isValidMonthKey("2026-01")).toBe(true);
    expect(isValidMonthKey("2026-12")).toBe(true);
    expect(isValidMonthKey("2026-00")).toBe(false);
    expect(isValidMonthKey("2026-13")).toBe(false);
    expect(isValidMonthKey("26-11")).toBe(false);

    expect(formatMonthLabel("2026-11")).toBe("November 2026");
    expect(formatMonthLabel("2026-01")).toBe("January 2026");
    expect(getCurrentMonthKey(new Date(2026, 10, 15))).toBe("2026-11");

    const sampleIso = new Date(2026, 10, 14, 18, 5).toISOString();
    expect(formatLocalDateTime(sampleIso, "12h")).toBe("Nov 14, 6:05 PM");
    expect(formatLocalDateTime(sampleIso, "24h")).toBe("Nov 14, 18:05");
  });

  it("builds, parses, advances, classifies, and suggests default month keys", () => {
    expect(buildMonthKey(2027, 0)).toBe("2027-01");
    expect(buildMonthKey(2026, 11)).toBe("2026-12");

    expect(parseMonthKey("2027-01")).toEqual({ year: 2027, monthIndex: 0 });
    expect(parseMonthKey("2026-12")).toEqual({ year: 2026, monthIndex: 11 });
    expect(parseMonthKey("invalid")).toBeNull();

    expect(getNextMonthKey("2026-11")).toBe("2026-12");
    expect(getNextMonthKey("2026-12")).toBe("2027-01");

    expect(classifyMonth("2027-01", "2026-11")).toBe("upcoming");
    expect(classifyMonth("2026-11", "2026-11")).toBe("current");
    expect(classifyMonth("2026-10", "2026-11")).toBe("past");

    expect(getDefaultNewMonthKey(["2026-10"], "2026-11")).toBe("2026-11");
    expect(getDefaultNewMonthKey(["2026-11"], "2026-11")).toBe("2026-12");
    expect(
      getDefaultNewMonthKey(["2026-11", "2026-12", "2027-01"], "2026-11")
    ).toBe("2027-02");
  });
});

describe("createInitialPlanFromRecurring", () => {
  it("clones recurring pockets with isRecurring=true and empty extraIncomes", () => {
    const recurring: RecurringConfig = {
      defaultIncome: 5000000,
      pockets: [
        { id: "pkt_rent", name: "Rent", amount: 1500000 },
        { id: "pkt_food", name: "Food", amount: 1000000 }
      ]
    };

    const plan = createInitialPlanFromRecurring("2026-11", recurring);
    expect(plan.month).toBe("2026-11");
    expect(plan.baseIncome).toBe(5000000);
    expect(plan.extraIncomes).toEqual([]);
    expect(plan.pockets).toEqual([
      { id: "pkt_rent", name: "Rent", amount: 1500000, isRecurring: true },
      { id: "pkt_food", name: "Food", amount: 1000000, isRecurring: true }
    ]);
  });
});

describe("computeMonthSummary", () => {
  it("computes total income, unallocated, pocket remainders, and total remaining", () => {
    const plan: MonthlyPlan = {
      month: "2026-11",
      baseIncome: 5000000, // 50,000
      extraIncomes: [
        { id: "inc_1", amount: 500000, note: "Bonus", createdAt: "2026-11-05T10:00:00Z" }
      ],
      pockets: [
        { id: "pkt_rent", name: "Rent", amount: 1500000, isRecurring: true },
        { id: "pkt_food", name: "Food", amount: 1000000, isRecurring: true }
      ]
    };

    const expenses: ExpenseEntry[] = [
      {
        filePath: "FinPlans/2026-11/expenses/2026-11-02-a.md",
        pocketId: "pkt_food",
        amount: 25050,
        note: "Lunch",
        createdAt: "2026-11-02T12:00:00.000Z"
      },
      {
        filePath: "FinPlans/2026-11/expenses/2026-11-05-b.md",
        pocketId: "pkt_food",
        amount: 100000,
        note: "Groceries",
        createdAt: "2026-11-05T18:00:00.000Z"
      },
      {
        filePath: "FinPlans/2026-11/expenses/2026-11-03-orphan.md",
        pocketId: "pkt_deleted",
        amount: 99900,
        note: "Should be ignored",
        createdAt: "2026-11-03T09:00:00.000Z"
      }
    ];

    const summary = computeMonthSummary(plan, expenses);

    expect(summary.totalIncome).toBe(5500000);
    expect(summary.extraIncomeTotal).toBe(500000);
    expect(summary.totalAllocated).toBe(2500000);
    expect(summary.unallocated).toBe(3000000);
    expect(summary.totalSpent).toBe(125050);
    // Remaining = (15,000 - 0) + (10,000 - 1,250.50) = 23,749.50 (excludes unallocated)
    expect(summary.totalRemaining).toBe(2374950);

    const food = summary.pockets[1];
    expect(food?.spent).toBe(125050);
    expect(food?.remaining).toBe(874950);
    expect(food?.expenseCount).toBe(2);
    // Sorted newest-first
    expect(food?.expenses[0]?.note).toBe("Groceries");
    expect(food?.expenses[1]?.note).toBe("Lunch");
  });

  it("allows negative unallocated and negative overspent pocket remainders", () => {
    const plan: MonthlyPlan = {
      month: "2026-11",
      baseIncome: 1000000, // 10,000
      extraIncomes: [],
      pockets: [
        { id: "pkt_1", name: "Bills", amount: 800000, isRecurring: true },
        { id: "pkt_2", name: "Fun", amount: 400000, isRecurring: false }
      ]
    };

    const expenses: ExpenseEntry[] = [
      {
        filePath: "a.md",
        pocketId: "pkt_1",
        amount: 900000, // overspent by 1,000
        note: "Repair",
        createdAt: "2026-11-10T10:00:00.000Z"
      },
      {
        filePath: "b.md",
        pocketId: "pkt_2",
        amount: 350000, // remaining 500
        note: "Movie",
        createdAt: "2026-11-11T10:00:00.000Z"
      }
    ];

    const summary = computeMonthSummary(plan, expenses);
    expect(summary.unallocated).toBe(-200000); // 10,000 - 12,000 = -2,000
    expect(summary.pockets[0]?.remaining).toBe(-100000); // -1,000
    expect(summary.pockets[1]?.remaining).toBe(50000); // +500
    expect(summary.totalRemaining).toBe(-50000); // -1,000 + 500 = -500
  });

  it("adjusts totalIncome and unallocated symmetrically for month fund transfers only", () => {
    const plan: MonthlyPlan = {
      month: "2026-12",
      baseIncome: 5000000, // 50,000
      extraIncomes: [
        { id: "inc_1", amount: 500000, note: "Bonus", createdAt: "2026-12-02T10:00:00Z" }
      ],
      pockets: [
        { id: "pkt_rent", name: "Rent", amount: 2000000, isRecurring: true }
      ]
    };

    const fundTransactions: FundTransaction[] = [
      {
        filePath: "t1.md",
        type: "month_to_fund",
        amount: 1000000, // -10,000 from Dec
        month: "2026-12",
        toFundId: "fnd_home",
        toFundName: "New Home",
        note: "Save",
        createdAt: "2026-12-05T10:00:00.000Z"
      },
      {
        filePath: "t2.md",
        type: "fund_to_month",
        amount: 300000, // +3,000 to Dec
        month: "2026-12",
        fromFundId: "fnd_home",
        fromFundName: "New Home",
        note: "Refund",
        createdAt: "2026-12-06T10:00:00.000Z"
      },
      {
        filePath: "t3.md",
        type: "month_to_fund",
        amount: 999900, // different month — ignored
        month: "2026-11",
        toFundId: "fnd_home",
        toFundName: "New Home",
        note: "Nov",
        createdAt: "2026-11-20T10:00:00.000Z"
      },
      {
        filePath: "t4.md",
        type: "deposit", // direct deposit — ignored
        amount: 500000,
        toFundId: "fnd_home",
        toFundName: "New Home",
        note: "Cash",
        createdAt: "2026-12-07T10:00:00.000Z"
      },
      {
        filePath: "t5.md",
        type: "fund_to_fund", // fund transfer — ignored
        amount: 200000,
        fromFundId: "fnd_home",
        toFundId: "fnd_emer",
        note: "Rebalance",
        createdAt: "2026-12-08T10:00:00.000Z"
      }
    ];

    const summary = computeMonthSummary(plan, [], fundTransactions);
    expect(summary.fundTransfersIn).toBe(300000);
    expect(summary.fundTransfersOut).toBe(1000000);
    expect(summary.fundTransfersNet).toBe(-700000);
    expect(summary.fundTransactions.map((t) => t.filePath)).toEqual(["t2.md", "t1.md"]);
    // 50,000 + 5,000 + 3,000 - 10,000 = 48,000
    expect(summary.totalIncome).toBe(4800000);
    // 48,000 - 20,000 = 28,000
    expect(summary.unallocated).toBe(2800000);
  });
});

describe("getAllMonthExpensesSorted", () => {
  it("maps pocket names, ignores orphaned expenses, and sorts newest-first", () => {
    const plan: MonthlyPlan = {
      month: "2026-12",
      baseIncome: 5000000,
      extraIncomes: [],
      pockets: [
        { id: "pkt_food", name: "Food", amount: 1000000, isRecurring: true },
        { id: "pkt_travel", name: "Travel", amount: 500000, isRecurring: false }
      ]
    };
    const expenses: ExpenseEntry[] = [
      {
        filePath: "a.md",
        pocketId: "pkt_food",
        amount: 10000,
        category: "eat-outs",
        note: "Breakfast",
        createdAt: "2026-12-01T08:00:00.000Z"
      },
      {
        filePath: "b.md",
        pocketId: "pkt_travel",
        amount: 25000,
        note: "Taxi",
        createdAt: "2026-12-01T10:00:00.000Z"
      },
      {
        filePath: "c.md",
        pocketId: "pkt_food",
        amount: 20000,
        note: "Lunch",
        createdAt: "2026-12-01T10:00:00.000Z"
      },
      {
        filePath: "orphan.md",
        pocketId: "pkt_gone",
        amount: 99999,
        note: "Ignored",
        createdAt: "2026-12-02T10:00:00.000Z"
      }
    ];

    const result = getAllMonthExpensesSorted(plan, expenses);
    expect(result.map((e) => e.filePath)).toEqual(["c.md", "b.md", "a.md"]);
    expect(result.map((e) => e.pocketName)).toEqual(["Food", "Travel", "Food"]);
    expect(result[2]?.category).toBe("eat-outs");
  });

  it("validates and labels expense categories", () => {
    expect(isExpenseCategory("groceries")).toBe(true);
    expect(isExpenseCategory("eat-outs")).toBe(true);
    expect(isExpenseCategory("transport")).toBe(true);
    expect(isExpenseCategory("medical")).toBe(true);
    expect(isExpenseCategory("sadaqah")).toBe(true);
    expect(isExpenseCategory("others")).toBe(true);
    expect(isExpenseCategory("unknown")).toBe(false);

    expect(getExpenseCategoryLabel("groceries")).toBe("Groceries");
    expect(getExpenseCategoryLabel("eat-outs")).toBe("Eat-outs");
    expect(getExpenseCategoryLabel("sadaqah")).toBe("Sadaqah");
    expect(getExpenseCategoryLabel(undefined)).toBeNull();
  });
});

describe("mergeMissingRecurringPockets", () => {
  it("appends newly added recurring templates without overwriting existing pockets", () => {
    const plan: MonthlyPlan = {
      month: "2026-11",
      baseIncome: 5000000,
      extraIncomes: [],
      pockets: [
        { id: "pkt_rent", name: "Rent (edited)", amount: 1800000, isRecurring: true },
        { id: "pkt_gift", name: "Gift", amount: 200000, isRecurring: false }
      ]
    };

    const recurring: RecurringConfig = {
      defaultIncome: 6000000,
      pockets: [
        { id: "pkt_rent", name: "Rent", amount: 1500000 },
        { id: "pkt_internet", name: "Internet", amount: 120000 },
        { id: "pkt_gym", name: "Gym", amount: 150000 }
      ]
    };

    const merged = mergeMissingRecurringPockets(plan, recurring);
    expect(merged.addedCount).toBe(2);
    expect(merged.plan.baseIncome).toBe(5000000);
    expect(merged.plan.pockets).toEqual([
      { id: "pkt_rent", name: "Rent (edited)", amount: 1800000, isRecurring: true },
      { id: "pkt_gift", name: "Gift", amount: 200000, isRecurring: false },
      { id: "pkt_internet", name: "Internet", amount: 120000, isRecurring: true },
      { id: "pkt_gym", name: "Gym", amount: 150000, isRecurring: true }
    ]);
  });

  it("returns addedCount 0 when all recurring templates already exist in the month", () => {
    const plan: MonthlyPlan = {
      month: "2026-11",
      baseIncome: 5000000,
      extraIncomes: [],
      pockets: [{ id: "pkt_rent", name: "Rent", amount: 1500000, isRecurring: true }]
    };

    const recurring: RecurringConfig = {
      defaultIncome: 5000000,
      pockets: [{ id: "pkt_rent", name: "Rent", amount: 1500000 }]
    };

    const merged = mergeMissingRecurringPockets(plan, recurring);
    expect(merged.addedCount).toBe(0);
    expect(merged.plan).toBe(plan);
  });
});

describe("orderPocketSummaries", () => {
  it("keeps active and overspent pockets first and moves zero-remaining pockets to the bottom", () => {
    const plan: MonthlyPlan = {
      month: "2026-11",
      baseIncome: 5000000,
      extraIncomes: [],
      pockets: [
        { id: "p_zero_1", name: "Rent", amount: 1500000, isRecurring: true },
        { id: "p_pos_1", name: "Food", amount: 1000000, isRecurring: true },
        { id: "p_zero_2", name: "Internet", amount: 0, isRecurring: false },
        { id: "p_neg", name: "Transport", amount: 200000, isRecurring: false },
        { id: "p_pos_2", name: "Fun", amount: 300000, isRecurring: false }
      ]
    };

    const expenses: ExpenseEntry[] = [
      {
        filePath: "e1.md",
        pocketId: "p_zero_1",
        amount: 1500000,
        note: "Paid",
        createdAt: "2026-11-01T10:00:00Z"
      },
      {
        filePath: "e2.md",
        pocketId: "p_neg",
        amount: 250000,
        note: "Cab",
        createdAt: "2026-11-02T10:00:00Z"
      }
    ];

    const summary = computeMonthSummary(plan, expenses);
    const ordered = orderPocketSummaries(summary.pockets);

    expect(ordered.map((s) => s.pocket.id)).toEqual([
      "p_pos_1",
      "p_neg",
      "p_pos_2",
      "p_zero_1",
      "p_zero_2"
    ]);
  });
});

describe("syncPlanRecurringFlags", () => {
  it("clears isRecurring when templates are deleted and sets true when matching IDs exist while keeping pockets intact", () => {
    const plan: MonthlyPlan = {
      month: "2026-12",
      baseIncome: 9000000,
      extraIncomes: [],
      pockets: [
        { id: "pkt_rent", name: "Rent", amount: 1500000, isRecurring: true },
        { id: "pkt_deleted", name: "Gym", amount: 250000, isRecurring: true },
        { id: "pkt_restored", name: "Internet", amount: 120000, isRecurring: false }
      ]
    };

    const recurring: RecurringConfig = {
      defaultIncome: 9000000,
      pockets: [
        { id: "pkt_rent", name: "Rent", amount: 1500000 },
        { id: "pkt_restored", name: "Internet", amount: 100000 }
      ]
    };

    const synced = syncPlanRecurringFlags(plan, recurring);
    expect(synced.changed).toBe(true);
    expect(synced.plan.pockets).toEqual([
      { id: "pkt_rent", name: "Rent", amount: 1500000, isRecurring: true },
      { id: "pkt_deleted", name: "Gym", amount: 250000, isRecurring: false },
      { id: "pkt_restored", name: "Internet", amount: 120000, isRecurring: true }
    ]);
  });

  it("returns changed=false and original plan when all flags already match", () => {
    const plan: MonthlyPlan = {
      month: "2026-12",
      baseIncome: 9000000,
      extraIncomes: [],
      pockets: [
        { id: "pkt_rent", name: "Rent", amount: 1500000, isRecurring: true },
        { id: "pkt_gift", name: "Gift", amount: 200000, isRecurring: false }
      ]
    };

    const recurring: RecurringConfig = {
      defaultIncome: 9000000,
      pockets: [{ id: "pkt_rent", name: "Rent", amount: 1500000 }]
    };

    const synced = syncPlanRecurringFlags(plan, recurring);
    expect(synced.changed).toBe(false);
    expect(synced.plan).toBe(plan);
  });
});

describe("filterPocketSummaries", () => {
  const plan: MonthlyPlan = {
    month: "2026-12",
    baseIncome: 10000000,
    extraIncomes: [],
    pockets: [
      { id: "p_active_rec", name: "Groceries", amount: 500000, isRecurring: true },
      { id: "p_active_one", name: "Travel", amount: 400000, isRecurring: false },
      { id: "p_over_one", name: "Gadgets", amount: 1000000, isRecurring: false },
      { id: "p_dep_rec", name: "Rent", amount: 1500000, isRecurring: true }
    ]
  };
  const expenses: ExpenseEntry[] = [
    {
      filePath: "e1.md",
      pocketId: "p_active_rec",
      amount: 200000,
      note: "",
      createdAt: "2026-12-01T10:00:00Z"
    },
    {
      filePath: "e2.md",
      pocketId: "p_over_one",
      amount: 1120000,
      note: "",
      createdAt: "2026-12-02T10:00:00Z"
    },
    {
      filePath: "e3.md",
      pocketId: "p_dep_rec",
      amount: 1500000,
      note: "",
      createdAt: "2026-12-03T10:00:00Z"
    }
  ];
  const { pockets } = computeMonthSummary(plan, expenses);

  it("filters across all six supported modes while preserving order", () => {
    expect(filterPocketSummaries(pockets, "all").map((p) => p.pocket.id)).toEqual([
      "p_active_rec",
      "p_active_one",
      "p_over_one",
      "p_dep_rec"
    ]);
    expect(filterPocketSummaries(pockets, "active").map((p) => p.pocket.id)).toEqual([
      "p_active_rec",
      "p_active_one"
    ]);
    expect(filterPocketSummaries(pockets, "overspent").map((p) => p.pocket.id)).toEqual([
      "p_over_one"
    ]);
    expect(filterPocketSummaries(pockets, "depleted").map((p) => p.pocket.id)).toEqual([
      "p_dep_rec"
    ]);
    expect(filterPocketSummaries(pockets, "recurring").map((p) => p.pocket.id)).toEqual([
      "p_active_rec",
      "p_dep_rec"
    ]);
    expect(filterPocketSummaries(pockets, "one-off").map((p) => p.pocket.id)).toEqual([
      "p_active_one",
      "p_over_one"
    ]);
  });
});

describe("getAdjacentMonthKeys", () => {
  it("steps chronologically across deduplicated valid months", () => {
    const months = ["2026-12", "2026-10", "invalid", "2026-11", "2026-12"];

    expect(getAdjacentMonthKeys(months, "2026-10")).toEqual({
      prev: null,
      next: "2026-11"
    });
    expect(getAdjacentMonthKeys(months, "2026-11")).toEqual({
      prev: "2026-10",
      next: "2026-12"
    });
    expect(getAdjacentMonthKeys(months, "2026-12")).toEqual({
      prev: "2026-11",
      next: null
    });
  });

  it("handles missing current month key cleanly", () => {
    const months = ["2026-09", "2026-12"];
    expect(getAdjacentMonthKeys(months, "2026-11")).toEqual({
      prev: "2026-09",
      next: "2026-12"
    });
    expect(getAdjacentMonthKeys([], "2026-11")).toEqual({
      prev: null,
      next: null
    });
  });
});

describe("computeSpendProgress", () => {
  it("formats fractional and whole percentages and clamps progress bars", () => {
    expect(computeSpendProgress(9355000, 10000000)).toEqual({
      spentPercent: 93.6,
      remainingPercentLabel: "6.5% left",
      isOverspent: false
    });
    expect(computeSpendProgress(0, 1000000)).toEqual({
      spentPercent: 0,
      remainingPercentLabel: "100% left",
      isOverspent: false
    });
    expect(computeSpendProgress(1000000, 1000000)).toEqual({
      spentPercent: 100,
      remainingPercentLabel: "0% left",
      isOverspent: false
    });
    expect(computeSpendProgress(1120000, 1000000)).toEqual({
      spentPercent: 100,
      remainingPercentLabel: "12% over",
      isOverspent: true
    });
  });

  it("handles zero budget with and without spending", () => {
    expect(computeSpendProgress(0, 0)).toEqual({
      spentPercent: 0,
      remainingPercentLabel: "0% left",
      isOverspent: false
    });
    expect(computeSpendProgress(50000, 0)).toEqual({
      spentPercent: 100,
      remainingPercentLabel: "Over budget",
      isOverspent: true
    });
  });
});

describe("movePocketBudgetInPlan", () => {
  const plan: MonthlyPlan = {
    month: "2026-12",
    baseIncome: 5000000,
    extraIncomes: [],
    pockets: [
      { id: "p1", name: "Groceries", amount: 1500000, isRecurring: true },
      { id: "p2", name: "Dining", amount: 500000, isRecurring: false }
    ]
  };

  it("moves budget atomically while keeping total allocated and unallocated invariant", () => {
    const updated = movePocketBudgetInPlan(plan, "p1", "p2", 300000);
    expect(updated.pockets[0]?.amount).toBe(1200000);
    expect(updated.pockets[1]?.amount).toBe(800000);
    expect(computeMonthSummary(updated, []).unallocated).toBe(
      computeMonthSummary(plan, []).unallocated
    );
  });

  it("rejects zero, negative, self, missing, and over-budget moves", () => {
    expect(() => movePocketBudgetInPlan(plan, "p1", "p2", 0)).toThrow();
    expect(() => movePocketBudgetInPlan(plan, "p1", "p2", -100)).toThrow();
    expect(() => movePocketBudgetInPlan(plan, "p1", "p1", 1000)).toThrow();
    expect(() => movePocketBudgetInPlan(plan, "p1", "missing", 1000)).toThrow();
    expect(() => movePocketBudgetInPlan(plan, "p2", "p1", 600000)).toThrow();
  });
});

describe("filterMonthExpenses", () => {
  const items: MonthExpenseItem[] = [
    {
      filePath: "e1.md",
      pocketId: "p1",
      pocketName: "Daily food",
      amount: 25000,
      category: "groceries",
      note: "Milk and eggs",
      createdAt: "2026-12-10T10:00:00.000Z"
    },
    {
      filePath: "e2.md",
      pocketId: "p2",
      pocketName: "Commute",
      amount: 10000,
      note: "Transport",
      createdAt: "2026-12-11T10:00:00.000Z"
    },
    {
      filePath: "e3.md",
      pocketId: "p1",
      pocketName: "Daily food",
      amount: 50000,
      category: "eat-outs",
      note: "Burger night",
      createdAt: "2026-12-12T10:00:00.000Z"
    }
  ];

  it("filters by pocket IDs, resolved category IDs, query, and combinations", () => {
    expect(
      filterMonthExpenses(items, DEFAULT_EXPENSE_CATEGORIES, {
        pocketIds: new Set(["p1"])
      }).map((x) => x.filePath)
    ).toEqual(["e1.md", "e3.md"]);

    // Matches dynamically note-resolved category ("Transport")
    expect(
      filterMonthExpenses(items, DEFAULT_EXPENSE_CATEGORIES, {
        categoryIds: new Set(["transport"])
      }).map((x) => x.filePath)
    ).toEqual(["e2.md"]);

    // Case-insensitive search across note, pocket name, and category label
    expect(
      filterMonthExpenses(items, DEFAULT_EXPENSE_CATEGORIES, { query: "milk" }).map(
        (x) => x.filePath
      )
    ).toEqual(["e1.md"]);
    expect(
      filterMonthExpenses(items, DEFAULT_EXPENSE_CATEGORIES, { query: "commute" }).map(
        (x) => x.filePath
      )
    ).toEqual(["e2.md"]);
    expect(
      filterMonthExpenses(items, DEFAULT_EXPENSE_CATEGORIES, { query: "eat-outs" }).map(
        (x) => x.filePath
      )
    ).toEqual(["e3.md"]);

    // Combined filter
    expect(
      filterMonthExpenses(items, DEFAULT_EXPENSE_CATEGORIES, {
        pocketIds: new Set(["p1"]),
        categoryIds: new Set(["eat-outs"]),
        query: "burger"
      }).map((x) => x.filePath)
    ).toEqual(["e3.md"]);
  });
});
