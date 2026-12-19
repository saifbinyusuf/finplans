import { describe, expect, it } from "vitest";
import {
  TREEMAP_OTHER_ID,
  buildExpenseTreemap,
  formatSharePercent
} from "../src/logic/treemap";

const item = (id: string, value: number) => ({ id, name: id, value });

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

  it("makes each tile's area proportional to its share and tiles the box exactly", () => {
    const { tiles } = buildExpenseTreemap([
      item("groceries", 32_000),
      item("rent", 25_000),
      item("eat", 16_000),
      item("gifts", 12_000),
      item("sadaqah", 8_000),
      item("transport", 7_000)
    ]);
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

  it("merges tiny buckets into Other", () => {
    const { tiles } = buildExpenseTreemap([
      item("a", 80_000),
      item("b", 15_000),
      item("c", 2_000),
      item("d", 3_000)
    ]);
    const other = tiles.find((t) => t.isOther);
    expect(other).toMatchObject({ id: TREEMAP_OTHER_ID, name: "Other", value: 5_000 });
    expect(tiles.map((t) => t.id)).not.toContain("c");
    expect(tiles.map((t) => t.id)).not.toContain("d");
  });

  it("keeps a lone small bucket under its own name", () => {
    const { tiles } = buildExpenseTreemap([item("a", 98_000), item("tiny", 2_000)]);
    expect(tiles.map((t) => t.id).sort()).toEqual(["a", "tiny"]);
    expect(tiles.some((t) => t.isOther)).toBe(false);
  });

  it("caps the tile count and folds the rest into Other", () => {
    const inputs = Array.from({ length: 12 }, (_, i) => item(`p${i}`, 10_000 - i));
    const { tiles } = buildExpenseTreemap(inputs, { maxTiles: 5, minShare: 0 });
    expect(tiles).toHaveLength(5);
    expect(tiles.filter((t) => t.isOther)).toHaveLength(1);
    const sum = tiles.reduce((s, t) => s + t.value, 0);
    expect(sum).toBe(inputs.reduce((s, t) => s + t.value, 0));
  });

  it("assigns dimension-aware size classes, wide flag, and ranks", () => {
    const { tiles } = buildExpenseTreemap([item("a", 60), item("b", 30), item("c", 10)], {
      minShare: 0
    });
    expect(tiles.map((t) => t.size)).toEqual(["lg", "lg", "sm"]);
    expect(tiles.map((t) => t.rank)).toEqual([0, 1, 2]);

    const equal5 = buildExpenseTreemap(
      [item("a", 20), item("b", 20), item("c", 20), item("d", 20), item("e", 20)],
      { minShare: 0 }
    );
    // 5th tile is only ~76px tall at 246px map height, so it downgrades from lg to md
    expect(equal5.tiles[4]?.size).toBe("md");

    const flatTen = buildExpenseTreemap(
      [item("a", 45), item("b", 45), item("c", 10)],
      { minShare: 0 }
    );
    expect(flatTen.tiles.find((t) => t.id === "c")).toMatchObject({ size: "sm", wide: true });

    const squareSmall = buildExpenseTreemap(
      [item("a", 60), item("b", 32), item("c", 4), item("d", 4)],
      { minShare: 0 }
    );
    expect(squareSmall.tiles.find((t) => t.id === "c")).toMatchObject({ size: "sm", wide: false });

    const mockup = buildExpenseTreemap([
      item("groceries", 32),
      item("rent", 25),
      item("eat", 16),
      item("gifts", 12),
      item("sadaqah", 8),
      item("other", 7)
    ]);
    expect(mockup.tiles.some((t) => t.wide)).toBe(true);
  });

  it("folds explicit otherId together with tiny and overflow buckets into a single tile", () => {
    const { tiles } = buildExpenseTreemap(
      [
        item("groceries", 40_000),
        item("rent", 25_000),
        item("eat-outs", 15_000),
        item("others", 12_000),
        item("tiny-a", 3_000),
        item("tiny-b", 2_000),
        item("overflow", 3_000)
      ],
      { otherId: "others", otherLabel: "Others", maxTiles: 4, minShare: 0.04 }
    );

    const othersTiles = tiles.filter((t) => t.isOther);
    expect(othersTiles).toHaveLength(1);
    expect(othersTiles[0]).toMatchObject({
      id: "others",
      name: "Others",
      value: 20_000,
      mergedNames: ["overflow", "tiny-a", "tiny-b"]
    });
    expect(tiles.map((t) => t.id).sort()).toEqual(["eat-outs", "groceries", "others", "rent"]);
  });

  it("never collapses all named buckets into Others 100% when untagged spending dominates", () => {
    const single = buildExpenseTreemap(
      [item("others", 97_000), item("groceries", 3_000)],
      { otherId: "others", otherLabel: "Others" }
    );
    expect(single.tiles.map((t) => t.id).sort()).toEqual(["groceries", "others"]);

    const multi = buildExpenseTreemap(
      [item("others", 96_000), item("groceries", 2_500), item("transport", 1_500)],
      { otherId: "others", otherLabel: "Others" }
    );
    expect(multi.tiles.map((t) => t.id).sort()).toEqual(["groceries", "others"]);
    expect(multi.tiles.find((t) => t.id === "others")).toMatchObject({
      value: 97_500,
      mergedNames: ["transport"]
    });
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
      mergedNames: []
    });
  });

  it("still keeps a lone small non-other bucket under its own name when others is absent", () => {
    const { tiles } = buildExpenseTreemap(
      [item("groceries", 98_000), item("transport", 2_000)],
      { otherId: "others", otherLabel: "Others" }
    );
    expect(tiles.map((t) => t.id).sort()).toEqual(["groceries", "transport"]);
    expect(tiles.some((t) => t.isOther)).toBe(false);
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
