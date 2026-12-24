import { describe, expect, it } from "vitest";
import {
  addExpenseCategory,
  aggregateExpensesByCategory,
  areDefaultExpenseCategories,
  createDefaultExpenseCategories,
  deleteExpenseCategory,
  findCategoryByNote,
  getDefaultPocketCategory,
  normalizeExpenseCategories,
  resolveExpenseCategory,
  slugifyCategoryId
} from "../src/logic/categories";
import { DEFAULT_EXPENSE_CATEGORIES, OTHERS_CATEGORY_ID } from "../src/types";

describe("normalizeExpenseCategories", () => {
  it("falls back to defaults for non-array input", () => {
    expect(normalizeExpenseCategories(undefined)).toEqual(DEFAULT_EXPENSE_CATEGORIES);
    expect(normalizeExpenseCategories(null)).toEqual(DEFAULT_EXPENSE_CATEGORIES);
    expect(normalizeExpenseCategories("bad")).toEqual(DEFAULT_EXPENSE_CATEGORIES);
  });

  it("deduplicates entries and always pins Others last", () => {
    const result = normalizeExpenseCategories([
      { id: OTHERS_CATEGORY_ID, label: "Others" },
      { id: "groceries", label: "Groceries" },
      { id: "GROCERIES", label: "Duplicate Id" },
      { id: "dup-label", label: "  groceries  " },
      { id: "rent", label: "  Rent  &  Bills " },
      { id: "x", label: "   " },
      null
    ]);
    expect(result).toEqual([
      { id: "groceries", label: "Groceries" },
      { id: "rent", label: "Rent & Bills" },
      { id: OTHERS_CATEGORY_ID, label: "Others" }
    ]);
  });

  it("keeps Others even when given an empty array", () => {
    expect(normalizeExpenseCategories([])).toEqual([
      { id: OTHERS_CATEGORY_ID, label: "Others" }
    ]);
  });
});

describe("slugifyCategoryId", () => {
  it("builds lowercase slugs, handles Unicode, avoids others, and resolves collisions", () => {
    expect(slugifyCategoryId("Rent bills")).toBe("rent-bills");
    expect(slugifyCategoryId("  Eat-Outs  ")).toBe("eat-outs");
    expect(slugifyCategoryId("বাজার")).toBe("বাজার");
    expect(slugifyCategoryId("Others")).not.toBe("others");
    expect(slugifyCategoryId("Others")).not.toBe("category");
    expect(slugifyCategoryId("Rent", ["rent", "rent-2"])).toBe("rent-3");

    // Lossy labels get deterministic hashes so distinct names never collide after delete/re-add
    const abAmp = slugifyCategoryId("A & B");
    const abSlash = slugifyCategoryId("A / B");
    expect(abAmp).not.toBe(abSlash);
    expect(slugifyCategoryId("A / B")).toBe(abSlash);
    expect(slugifyCategoryId("C++")).not.toBe(slugifyCategoryId("C"));
    expect(slugifyCategoryId("!!!")).not.toBe(slugifyCategoryId("???"));
  });
});

describe("Unicode NFC normalization & delete/re-add safety", () => {
  it("deduplicates and matches NFC vs NFD strings identically", () => {
    const cafeNfc = "Café";
    const cafeNfd = "Cafe\u0301";
    const added = addExpenseCategory(createDefaultExpenseCategories(), cafeNfc);
    expect(added.error).toBeUndefined();
    expect(addExpenseCategory(added.categories, cafeNfd).error).toBe(
      "A category with this name already exists."
    );
    expect(findCategoryByNote(cafeNfd, added.categories)?.label).toBe(cafeNfc);

    const bnNfc = "ঘর\u0921\u093c";
    const bnNfd = bnNfc.normalize("NFD");
    const bnAdded = addExpenseCategory(createDefaultExpenseCategories(), bnNfc);
    expect(findCategoryByNote(bnNfd, bnAdded.categories)?.id).toBe(bnAdded.added?.id);
  });

  it("does not hijack deleted sibling category expenses when re-adding a lossy name", () => {
    const base = createDefaultExpenseCategories();
    const withAmp = addExpenseCategory(base, "A & B");
    const withBoth = addExpenseCategory(withAmp.categories, "A / B");
    const ampId = withAmp.added?.id ?? "";
    const slashId = withBoth.added?.id ?? "";
    expect(ampId).not.toBe(slashId);

    const withoutBoth = deleteExpenseCategory(
      deleteExpenseCategory(withBoth.categories, ampId),
      slashId
    );
    const readdedSlash = addExpenseCategory(withoutBoth, "A / B");
    expect(readdedSlash.added?.id).toBe(slashId);
    expect(
      resolveExpenseCategory({ category: ampId, note: "Old amp" }, readdedSlash.categories).id
    ).toBe(OTHERS_CATEGORY_ID);
    expect(
      resolveExpenseCategory({ category: slashId, note: "Old slash" }, readdedSlash.categories).id
    ).toBe(slashId);
  });
});

describe("findCategoryByNote & resolveExpenseCategory", () => {
  const defaults = createDefaultExpenseCategories();

  it("matches exact trimmed category names case-insensitively", () => {
    expect(findCategoryByNote("  groceries  ", defaults)?.id).toBe("groceries");
    expect(findCategoryByNote("EAT-OUTS", defaults)?.id).toBe("eat-outs");
    expect(findCategoryByNote("Groceries for dinner", defaults)).toBeNull();
    expect(findCategoryByNote("", defaults)).toBeNull();
  });

  it("keeps explicit active non-others categories over note matches", () => {
    expect(
      resolveExpenseCategory({ category: "medical", note: "Groceries" }, defaults).id
    ).toBe("medical");
    // Also matches hand-edited frontmatter containing a category display label
    expect(
      resolveExpenseCategory({ category: "Eat-outs", note: "Groceries" }, defaults).id
    ).toBe("eat-outs");
  });

  it("matches note when category is others or missing", () => {
    expect(
      resolveExpenseCategory({ category: OTHERS_CATEGORY_ID, note: "  transport " }, defaults).id
    ).toBe("transport");
    expect(
      resolveExpenseCategory({ note: "SADAQAH" }, defaults).id
    ).toBe("sadaqah");
    expect(
      resolveExpenseCategory({ category: OTHERS_CATEGORY_ID, note: "Coffee at cafe" }, defaults).id
    ).toBe(OTHERS_CATEGORY_ID);
  });

  it("falls back when a category is deleted and reconnects when re-added", () => {
    const withoutSadaqah = deleteExpenseCategory(defaults, "sadaqah");
    expect(
      resolveExpenseCategory({ category: "sadaqah", note: "Charity" }, withoutSadaqah).id
    ).toBe(OTHERS_CATEGORY_ID);
    expect(
      resolveExpenseCategory({ category: "sadaqah", note: "Medical" }, withoutSadaqah).id
    ).toBe("medical");

    const readded = addExpenseCategory(withoutSadaqah, "Sadaqah").categories;
    expect(
      resolveExpenseCategory({ category: "sadaqah", note: "Charity" }, readded).id
    ).toBe("sadaqah");
  });
});

describe("add/delete/default category helpers", () => {
  it("inserts new categories before Others and rejects blanks or duplicates", () => {
    const defaults = createDefaultExpenseCategories();
    const added = addExpenseCategory(defaults, "  Gifts & Gadgets  ");
    expect(added.error).toBeUndefined();
    expect(added.added?.label).toBe("Gifts & Gadgets");
    expect(added.added?.id.startsWith("gifts-gadgets-")).toBe(true);
    expect(added.categories[added.categories.length - 1]?.id).toBe(OTHERS_CATEGORY_ID);
    expect(added.categories[added.categories.length - 2]?.id).toBe(added.added?.id);

    expect(addExpenseCategory(added.categories, "   ").error).toBe("Enter a category name.");
    expect(addExpenseCategory(added.categories, "x".repeat(41)).error).toBe(
      "Category name must be 40 characters or fewer."
    );
    expect(addExpenseCategory(added.categories, "gifts & gadgets").error).toBe(
      "A category with this name already exists."
    );
    expect(addExpenseCategory(added.categories, "others").error).toBe(
      "A category with this name already exists."
    );
  });

  it("refuses to delete Others and detects default state", () => {
    const defaults = createDefaultExpenseCategories();
    expect(areDefaultExpenseCategories(defaults)).toBe(true);

    const same = deleteExpenseCategory(defaults, OTHERS_CATEGORY_ID);
    expect(areDefaultExpenseCategories(same)).toBe(true);

    const trimmed = deleteExpenseCategory(defaults, "medical");
    expect(areDefaultExpenseCategories(trimmed)).toBe(false);
    expect(trimmed.some((c) => c.id === "medical")).toBe(false);
  });
});

describe("aggregateExpensesByCategory", () => {
  it("sums integer minor units across explicit, note-matched, legacy, and deleted expenses", () => {
    const categories = addExpenseCategory(
      deleteExpenseCategory(createDefaultExpenseCategories(), "medical"),
      "Gifts"
    ).categories;

    const aggregated = aggregateExpensesByCategory(
      [
        { amount: 12_000, category: "groceries", note: "Market" },
        { amount: 8_050, category: OTHERS_CATEGORY_ID, note: "  GROCERIES " },
        { amount: 5_000, note: "gifts" },
        { amount: 3_000, category: "medical", note: "Pharmacy" },
        { amount: 2_000, category: OTHERS_CATEGORY_ID, note: "Random" },
        { amount: 0, category: "transport", note: "Ignored zero" }
      ],
      categories
    );

    const map = new Map(aggregated.map((item) => [item.id, item]));
    expect(map.get("groceries")).toEqual({ id: "groceries", name: "Groceries", value: 20_050 });
    expect(map.get("gifts")).toEqual({ id: "gifts", name: "Gifts", value: 5_000 });
    expect(map.get(OTHERS_CATEGORY_ID)).toEqual({
      id: OTHERS_CATEGORY_ID,
      name: "Others",
      value: 5_000
    });
    expect(map.has("transport")).toBe(false);
    expect(map.has("medical")).toBe(false);
  });

  it("nets negative refund entries against positive expenses in the same category", () => {
    const categories = createDefaultExpenseCategories();
    const aggregated = aggregateExpensesByCategory(
      [
        { amount: 100_000, category: "groceries", note: "Purchase" },
        { amount: -40_000, category: "groceries", note: "Refund" },
        { amount: 10_000, category: "transport", note: "Ride" },
        { amount: -10_000, category: "transport", note: "Reimbursed" }
      ],
      categories
    );
    expect(aggregated).toEqual([{ id: "groceries", name: "Groceries", value: 60_000 }]);
  });
});

describe("getDefaultPocketCategory", () => {
  const defaults = createDefaultExpenseCategories();

  it("matches exact pocket name against active categories first", () => {
    expect(getDefaultPocketCategory("Groceries", [], defaults)).toBe("groceries");
    expect(
      getDefaultPocketCategory(
        "  eat-outs ",
        [{ category: "medical", note: "Clinic" }],
        defaults
      )
    ).toBe("eat-outs");
    expect(
      getDefaultPocketCategory(
        "Others",
        [{ category: "medical", note: "Clinic" }],
        defaults
      )
    ).toBe(OTHERS_CATEGORY_ID);
  });

  it("uses the most recent expense category when pocket name does not match", () => {
    expect(
      getDefaultPocketCategory(
        "Commute",
        [
          { category: "transport", note: "Rickshaw" },
          { category: "medical", note: "Clinic" }
        ],
        defaults
      )
    ).toBe("transport");

    // Also picks up note-matched categories on the latest expense
    expect(
      getDefaultPocketCategory("Daily spend", [{ note: "  Sadaqah " }], defaults)
    ).toBe("sadaqah");
  });

  it("falls back to others when latest expense is others, deleted, or pocket is empty", () => {
    expect(getDefaultPocketCategory("Daily spend", [], defaults)).toBe(OTHERS_CATEGORY_ID);
    expect(
      getDefaultPocketCategory(
        "General",
        [
          { category: OTHERS_CATEGORY_ID, note: "Haircut" },
          { category: "medical", note: "Old pharmacy visit" }
        ],
        defaults
      )
    ).toBe(OTHERS_CATEGORY_ID);
    expect(
      getDefaultPocketCategory(
        "General",
        [{ category: "deleted-custom", note: "Misc" }],
        defaults
      )
    ).toBe(OTHERS_CATEGORY_ID);
  });
});
