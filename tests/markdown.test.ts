import { describe, expect, it } from "vitest";
import {
  buildExpenseFilename,
  buildFundTransactionFilename,
  parseExpenseMarkdown,
  parseFundTransactionMarkdown,
  parseFundsMarkdown,
  parsePlanMarkdown,
  parseRecurringMarkdown,
  serializeExpenseMarkdown,
  serializeFundTransactionMarkdown,
  serializeFundsMarkdown,
  serializePlanMarkdown,
  serializeRecurringMarkdown
} from "../src/storage/markdown";
import type { FundTransaction, FundsConfig, MonthlyPlan, RecurringConfig } from "../src/types";

describe("recurring.md codec", () => {
  it("round-trips recurring config including special characters and empty list", () => {
    const config: RecurringConfig = {
      defaultIncome: 10000000,
      pockets: [
        { id: "pkt_1", name: "House rent: Dhanmondi", amount: 2500000 },
        { id: "pkt_2", name: "Coffee \"treats\"", amount: 150050 }
      ]
    };

    const md = serializeRecurringMarkdown(config, "৳");
    expect(md).toContain("# Recurring budget templates");
    expect(md).toContain("৳100,000");

    const parsed = parseRecurringMarkdown(md);
    expect(parsed).toEqual(config);

    const emptyMd = serializeRecurringMarkdown({ defaultIncome: 0, pockets: [] }, "৳");
    expect(parseRecurringMarkdown(emptyMd)).toEqual({ defaultIncome: 0, pockets: [] });
  });
});

describe("plan.md codec", () => {
  it("round-trips monthly plan with extra incomes and mixed pockets", () => {
    const plan: MonthlyPlan = {
      month: "2026-11",
      baseIncome: 5000000,
      extraIncomes: [
        {
          id: "inc_a1b2",
          amount: 500025,
          note: "Freelance: UI \"fix\"",
          createdAt: "2026-11-12T10:15:00.000Z"
        }
      ],
      pockets: [
        { id: "pkt_rent", name: "Rent", amount: 1500000, isRecurring: true },
        { id: "pkt_gift", name: "Gift", amount: 300000, isRecurring: false }
      ]
    };

    const md = serializePlanMarkdown(plan, "৳");
    expect(md).toContain("# FinPlans — 2026-11");

    // Simulate user adding notes below frontmatter
    const userEdited = `${md}\nCustom user note below body.\n`;
    const parsed = parsePlanMarkdown(userEdited, "2026-11");
    expect(parsed).toEqual(plan);
  });

  it("handles empty extra_incomes and pockets gracefully", () => {
    const emptyPlan: MonthlyPlan = {
      month: "2026-12",
      baseIncome: 2500000,
      extraIncomes: [],
      pockets: []
    };

    const md = serializePlanMarkdown(emptyPlan, "৳");
    expect(parsePlanMarkdown(md, "2026-12")).toEqual(emptyPlan);
  });
});

describe("expense markdown codec", () => {
  it("round-trips expense entry with Unicode, quotes, and category", () => {
    const expense = {
      pocketId: "pkt_food",
      amount: 45050,
      category: "groceries" as const,
      note: "Lunch: rice & fish (৳)",
      createdAt: "2026-11-14T18:30:12.000Z"
    };

    const md = serializeExpenseMarkdown(expense, "Food", "৳");
    expect(md).toContain("# Expense — ৳450.50");
    expect(md).toContain("category: \"groceries\"");
    expect(md).toContain("- Category: Groceries");

    const parsed = parseExpenseMarkdown(
      md,
      "FinPlans/2026-11/expenses/2026-11-14-183012-ab12.md"
    );
    expect(parsed).toEqual({
      filePath: "FinPlans/2026-11/expenses/2026-11-14-183012-ab12.md",
      ...expense
    });
  });

  it("omits category when unset and preserves custom category ids cleanly", () => {
    const uncategorized = {
      pocketId: "pkt_food",
      amount: 12000,
      note: "Snacks",
      createdAt: "2026-11-14T18:30:12.000Z"
    };
    const md = serializeExpenseMarkdown(uncategorized, "Food", "৳");
    expect(md).not.toContain("category:");
    expect(md).not.toContain("- Category:");
    expect(parseExpenseMarkdown(md, "legacy.md")).toEqual({
      filePath: "legacy.md",
      ...uncategorized
    });

    const customExpense = {
      pocketId: "pkt_food",
      amount: 5000,
      category: "gifts-gadgets",
      note: "Headphones",
      createdAt: "2026-11-14T18:30:12.000Z"
    };
    const customMd = serializeExpenseMarkdown(customExpense, "Food", "৳", "12h", [
      { id: "gifts-gadgets", label: "Gifts & Gadgets" },
      { id: "others", label: "Others" }
    ]);
    expect(customMd).toContain("category: \"gifts-gadgets\"");
    expect(customMd).toContain("- Category: Gifts & Gadgets");
    expect(parseExpenseMarkdown(customMd, "custom.md")).toEqual({
      filePath: "custom.md",
      ...customExpense
    });
  });

  it("returns null for malformed expense markdown", () => {
    expect(parseExpenseMarkdown("No frontmatter here", "a.md")).toBeNull();
    expect(parseExpenseMarkdown("---\nnote: \"Missing pocket\"\n---\n", "b.md")).toBeNull();
  });

  it("formats collision-resistant expense filenames", () => {
    const date = new Date(2026, 10, 4, 9, 5, 7);
    expect(buildExpenseFilename(date, "k9z2")).toBe("2026-11-04-090507-k9z2.md");
    expect(buildFundTransactionFilename(date, "a1b2")).toBe("2026-11-04-090507-a1b2.md");
  });
});

describe("funds.md codec", () => {
  it("round-trips funds with and without targets, special chars, and empty list", () => {
    const config: FundsConfig = {
      funds: [
        { id: "fnd_home", name: "New home: \"Dhanmondi\"", target: 50000000 },
        { id: "fnd_emer", name: "Emergency buffer" }
      ]
    };

    const md = serializeFundsMarkdown(config, "৳");
    expect(md).toContain("# Funds");
    expect(md).toContain("(target: ৳500,000)");
    expect(parseFundsMarkdown(md)).toEqual(config);

    const emptyMd = serializeFundsMarkdown({ funds: [] }, "৳");
    expect(emptyMd).toContain("No funds configured.");
    expect(parseFundsMarkdown(emptyMd)).toEqual({ funds: [] });
  });
});

describe("fund transaction markdown codec", () => {
  it("round-trips all 5 transaction types", () => {
    const samples: Array<Omit<FundTransaction, "filePath">> = [
      {
        type: "month_to_fund",
        amount: 250050,
        toFundId: "fnd_home",
        toFundName: "New home",
        month: "2026-12",
        note: "Monthly saving: \"Dec\"",
        createdAt: "2026-12-01T10:00:00.000Z"
      },
      {
        type: "fund_to_month",
        amount: 100000,
        fromFundId: "fnd_home",
        fromFundName: "New home",
        month: "2026-12",
        note: "Cover bill",
        createdAt: "2026-12-02T10:00:00.000Z"
      },
      {
        type: "fund_to_fund",
        amount: 50000,
        fromFundId: "fnd_home",
        fromFundName: "New home",
        toFundId: "fnd_emer",
        toFundName: "Emergency",
        note: "Split",
        createdAt: "2026-12-03T10:00:00.000Z"
      },
      {
        type: "deposit",
        amount: 300000,
        toFundId: "fnd_emer",
        toFundName: "Emergency",
        note: "Opening balance",
        createdAt: "2026-12-04T10:00:00.000Z"
      },
      {
        type: "withdraw",
        amount: 75025,
        fromFundId: "fnd_emer",
        fromFundName: "Emergency",
        note: "Repair",
        createdAt: "2026-12-05T10:00:00.000Z"
      }
    ];

    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i];
      if (!sample) {
        continue;
      }
      const path = `FinPlans/funds/transactions/tx-${i}.md`;
      const md = serializeFundTransactionMarkdown(sample, "৳");
      const parsed = parseFundTransactionMarkdown(md, path);
      expect(parsed).toEqual({ filePath: path, ...sample });
    }
  });

  it("returns null for malformed fund transaction markdown", () => {
    expect(parseFundTransactionMarkdown("no frontmatter", "x.md")).toBeNull();
    expect(
      parseFundTransactionMarkdown("---\ntype: \"unknown\"\namount: 10\n---\n", "x.md")
    ).toBeNull();
    expect(
      parseFundTransactionMarkdown(
        "---\ntype: \"deposit\"\namount: 0\nto_fund_id: \"fnd_1\"\n---\n",
        "x.md"
      )
    ).toBeNull();
    expect(
      parseFundTransactionMarkdown(
        "---\ntype: \"fund_to_fund\"\namount: 10\nfrom_fund_id: \"fnd_1\"\nto_fund_id: \"fnd_1\"\n---\n",
        "x.md"
      )
    ).toBeNull();
    expect(
      parseFundTransactionMarkdown(
        "---\ntype: \"month_to_fund\"\namount: 10\nto_fund_id: \"fnd_1\"\n---\n",
        "x.md"
      )
    ).toBeNull();
  });
});
