import { describe, expect, it } from "vitest";
import {
  buildExpenseFilename,
  parseExpenseMarkdown,
  parsePlanMarkdown,
  parseRecurringMarkdown,
  serializeExpenseMarkdown,
  serializePlanMarkdown,
  serializeRecurringMarkdown
} from "../src/storage/markdown";
import type { MonthlyPlan, RecurringConfig } from "../src/types";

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
    expect(md).toContain("৳1,00,000");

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
  it("round-trips expense entry with Unicode and quotes", () => {
    const expense = {
      pocketId: "pkt_food",
      amount: 45050,
      note: "Lunch: rice & fish (৳)",
      createdAt: "2026-11-14T18:30:12.000Z"
    };

    const md = serializeExpenseMarkdown(expense, "Food", "৳");
    expect(md).toContain("# Expense — ৳450.50");

    const parsed = parseExpenseMarkdown(
      md,
      "FinPlans/2026-11/expenses/2026-11-14-183012-ab12.md"
    );
    expect(parsed).toEqual({
      filePath: "FinPlans/2026-11/expenses/2026-11-14-183012-ab12.md",
      ...expense
    });
  });

  it("returns null for malformed expense markdown", () => {
    expect(parseExpenseMarkdown("No frontmatter here", "a.md")).toBeNull();
    expect(parseExpenseMarkdown("---\nnote: \"Missing pocket\"\n---\n", "b.md")).toBeNull();
  });

  it("formats collision-resistant expense filenames", () => {
    const date = new Date(2026, 10, 4, 9, 5, 7);
    expect(buildExpenseFilename(date, "k9z2")).toBe("2026-11-04-090507-k9z2.md");
  });
});
