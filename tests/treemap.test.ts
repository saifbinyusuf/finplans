import { describe, expect, it } from "vitest";
import {
  TREEMAP_OTHER_ID,
  buildExpenseTreemap,
  computeVisualShares,
  formatSharePercent
} from "../src/logic/treemap";

const item = (id: string, value: number) => ({ id, name: id, value });

describe("computeVisualShares", () => {
  it("keeps proportions unchanged when floor is 0 or only one tile exists", () => {
    expect(computeVisualShares([1], 0.1)).toEqual([1]);
    expect(computeVisualShares([0.97, 0.03], 0)).toEqual([0.97, 0.03]);
  });

  it("floors 2-tile splits at 18% and sums to 1", () => {
    const shares = computeVisualShares([0.97, 0.03], 0.1);
    expect(shares[0]).toBeCloseTo(0.82, 6);
    expect(shares[1]).toBeCloseTo(0.18, 6);
  });

  it("floors small slices in multi-tile splits while preserving total sum of 1", () => {
    const shares = computeVisualShares([0.94, 0.03, 0.03], 0.1);
    expect(shares[0]).toBeCloseTo(0.8, 6);
    expect(shares[1]).toBeCloseTo(0.1, 6);
    expect(shares[2]).toBeCloseTo(0.1, 6);
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
});

describe("buildExpenseTreemap", () => {
  it("returns no tiles when nothing was spent", () => {
    expect(buildExpenseTreemap([])).toEqual({ total: 0, tiles: [] });
    expect(buildExpenseTreemap([item("a", 0), item("b", 0)]).tiles).toEqual([]);
  });

  it("gives a single pocket the whole box", () => {
    const { total, tiles } = buildExpenseTreemap([item("rent", 500_000)]);
    expect(total).toBe(500_000);
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatchObject({ x: 0, y: 0, w: 100, h: 100, percentLabel: "100%" });
  });

  it("keeps exact area proportionality when minVisualShare is 0 and tiles the box exactly", () => {
    const { tiles } = buildExpenseTreemap(
      [
        item("groceries", 32_000),
        item("rent", 25_000),
        item("eat", 16_000),
        item("gifts", 12_000),
        item("sadaqah", 8_000),
        item("transport", 7_000)
      ],
      { minVisualShare: 0 }
    );
    let areaSum = 0;
    for (const tile of tiles) {
      const area = (tile.w * tile.h) / 10_000;
      expect(area).toBeCloseTo(tile.share, 6);
      expect(tile.x).toBeGreaterThanOrEqual(-1e-9);
      expect(tile.y).toBeGreaterThanOrEqual(-1e-9);
      expect(tile.x + tile.w).toBeLessThanOrEqual(100 + 1e-9);
      expect(tile.y + tile.h).toBeLessThanOrEqual(100 + 1e-9);
      areaSum += area;
    }
    expect(areaSum).toBeCloseTo(1, 6);
  });

  it("orders tiles by size with the largest at the top-left", () => {
    const { tiles } = buildExpenseTreemap([item("small", 10), item("big", 90)]);
    expect(tiles[0]?.id).toBe("big");
    expect(tiles[0]).toMatchObject({ x: 0, y: 0 });
  });

  it("gives a 3% tile a full-width readable horizontal bar while preserving real percentages", () => {
    const { tiles } = buildExpenseTreemap(
      [item("others", 97_000), item("sadaqah", 3_000)],
      { otherId: "others", otherLabel: "Others" }
    );
    const others = tiles.find((t) => t.id === "others");
    const sadaqah = tiles.find((t) => t.id === "sadaqah");
    expect(others).toMatchObject({
      percentLabel: "97%",
      isOther: true,
      w: 100,
      h: 82
    });
    expect(sadaqah).toMatchObject({
      percentLabel: "3%",
      isOther: false,
      size: "sm",
      wide: true,
      w: 100,
      h: 18
    });
  });

  it("keeps two 3% tiles visibly readable side by side", () => {
    const { tiles } = buildExpenseTreemap(
      [item("others", 94_000), item("sadaqah", 3_000), item("groceries", 3_000)],
      { otherId: "others", otherLabel: "Others" }
    );
    expect(tiles).toHaveLength(3);
    for (const tile of tiles) {
      expect(tile.size).not.toBe("xs");
    }
    const sadaqah = tiles.find((t) => t.id === "sadaqah");
    expect(sadaqah?.w).toBeCloseTo(50, 6);
    expect(sadaqah?.h).toBeCloseTo(20, 6);
  });

  it("strictly merges all < 3% items into Others/Other with itemized amounts", () => {
    const catResult = buildExpenseTreemap(
      [
        item("others", 96_000),
        item("groceries", 2_400),
        item("medical", 1_000),
        item("transport", 600)
      ],
      { otherId: "others", otherLabel: "Others" }
    );
    expect(catResult.tiles).toHaveLength(1);
    expect(catResult.tiles[0]).toMatchObject({
      id: "others",
      name: "Others",
      value: 100_000,
      percentLabel: "100%",
      isOther: true,
      directOtherValue: 96_000,
      mergedNames: ["groceries", "medical", "transport"],
      mergedItems: [
        { id: "groceries", name: "groceries", value: 2_400 },
        { id: "medical", name: "medical", value: 1_000 },
        { id: "transport", name: "transport", value: 600 }
      ]
    });

    const pocketResult = buildExpenseTreemap([item("rent", 98_000), item("coffee", 2_000)]);
    expect(pocketResult.tiles).toHaveLength(2);
    expect(pocketResult.tiles.find((t) => t.isOther)).toMatchObject({
      id: TREEMAP_OTHER_ID,
      name: "Other",
      value: 2_000,
      percentLabel: "2%",
      directOtherValue: 0,
      mergedItems: [{ id: "coffee", name: "coffee", value: 2_000 }],
      h: 18
    });
  });

  it("keeps the 7th item under its own name when all 7 items are >= 3%", () => {
    const { tiles } = buildExpenseTreemap([
      item("a", 20),
      item("b", 18),
      item("c", 16),
      item("d", 14),
      item("e", 12),
      item("f", 10),
      item("g", 10)
    ]);
    expect(tiles).toHaveLength(7);
    expect(tiles.some((t) => t.isOther)).toBe(false);
  });

  it("caps the tile count at maxTiles and folds overflow into Other", () => {
    const inputs = Array.from({ length: 12 }, (_, i) => item(`p${i}`, 10_000 - i));
    const { tiles } = buildExpenseTreemap(inputs, { maxTiles: 5, minShare: 0 });
    expect(tiles).toHaveLength(5);
    expect(tiles.filter((t) => t.isOther)).toHaveLength(1);
    const sum = tiles.reduce((s, t) => s + t.value, 0);
    expect(sum).toBe(inputs.reduce((s, t) => s + t.value, 0));
  });

  it("lays out the mockup distribution horizontally with zero xs tiles", () => {
    const { tiles } = buildExpenseTreemap([
      item("groceries", 32),
      item("rent", 25),
      item("eat", 16),
      item("gifts", 12),
      item("sadaqah", 8),
      item("other", 7)
    ]);
    for (const tile of tiles) {
      expect(tile.size).not.toBe("xs");
    }
    const topLeft = tiles.find((t) => t.id === "groceries");
    const topRight = tiles.find((t) => t.id === "rent");
    expect(topLeft?.y).toBe(0);
    expect(topRight?.y).toBe(0);
    expect(topLeft?.h).toBeCloseTo(topRight?.h ?? -1, 6);
  });

  it("folds explicit otherId together with tiny and overflow buckets into a single tile", () => {
    const { tiles } = buildExpenseTreemap(
      [
        item("groceries", 40_000),
        item("rent", 25_000),
        item("eat-outs", 15_000),
        item("others", 12_000),
        item("tiny-a", 2_500),
        item("tiny-b", 2_500),
        item("overflow", 3_000)
      ],
      { otherId: "others", otherLabel: "Others", maxTiles: 4, minShare: 0.03 }
    );

    const othersTiles = tiles.filter((t) => t.isOther);
    expect(othersTiles).toHaveLength(1);
    expect(othersTiles[0]).toMatchObject({
      id: "others",
      name: "Others",
      value: 20_000,
      directOtherValue: 12_000,
      mergedNames: ["overflow", "tiny-a", "tiny-b"],
      mergedItems: [
        { id: "overflow", name: "overflow", value: 3_000 },
        { id: "tiny-a", name: "tiny-a", value: 2_500 },
        { id: "tiny-b", name: "tiny-b", value: 2_500 }
      ]
    });
    expect(tiles.map((t) => t.id).sort()).toEqual(["eat-outs", "groceries", "others", "rent"]);
  });

  it("keeps a lone explicit otherId entry marked as isOther", () => {
    const { tiles } = buildExpenseTreemap(
      [item("groceries", 90_000), item("others", 10_000)],
      { otherId: "others", otherLabel: "Others" }
    );
    expect(tiles.find((t) => t.id === "others")).toMatchObject({
      isOther: true,
      name: "Others",
      rank: -1,
      directOtherValue: 10_000,
      mergedItems: [],
      mergedNames: []
    });
  });

  it("uses custom refWidth/refHeight and landscape aspect ratio for desktop layouts", () => {
    const inputs = [
      item("groceries", 40_000),
      item("rent", 28_000),
      item("eat", 18_000),
      item("transport", 14_000)
    ];
    const defaultResult = buildExpenseTreemap(inputs);
    const desktopLandscape = buildExpenseTreemap(inputs, {
      width: 560,
      height: 230,
      refWidth: 560,
      refHeight: 230
    });

    // Default portrait stacks the first row along top (full width or horizontal split).
    // Landscape places the largest item as a left column spanning full height.
    const defaultTop = defaultResult.tiles.find((t) => t.id === "groceries");
    const landscapeTop = desktopLandscape.tiles.find((t) => t.id === "groceries");
    expect(defaultTop?.w).toBeGreaterThan(defaultTop?.h ?? 0);
    expect(landscapeTop?.h).toBe(100);
    expect(landscapeTop?.size).toBe("lg");

    // A narrow/compact reference box downgrades density compared to a roomy desktop box.
    const tinyRef = buildExpenseTreemap(inputs, {
      width: 340,
      height: 280,
      refWidth: 160,
      refHeight: 120
    });
    const roomyRef = buildExpenseTreemap(inputs, {
      width: 340,
      height: 280,
      refWidth: 340,
      refHeight: 280
    });
    expect(tinyRef.tiles.find((t) => t.id === "eat")?.size).toBe("xs");
    expect(roomyRef.tiles.find((t) => t.id === "eat")?.size).toBe("md");
    expect(roomyRef.tiles.find((t) => t.id === "groceries")?.size).toBe("lg");
  });
});

describe("formatSharePercent", () => {
  it("rounds, floors tiny shares, and avoids 100% for partial totals", () => {
    expect(formatSharePercent(0.324)).toBe("32%");
    expect(formatSharePercent(0.005)).toBe("<1%");
    expect(formatSharePercent(0.996)).toBe("99%");
    expect(formatSharePercent(1)).toBe("100%");
  });
});
