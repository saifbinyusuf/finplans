import { describe, expect, it } from "vitest";
import {
  type DragSlotRect,
  computeAutoScrollVelocity,
  computeDragDropIndex,
  reorderItemsByIds
} from "../src/logic/reorder";

describe("reorderItemsByIds", () => {
  const base = [
    { id: "a", name: "A" },
    { id: "b", name: "B" },
    { id: "c", name: "C" },
    { id: "d", name: "D" }
  ];

  it("reorders all items when all IDs are provided", () => {
    const res = reorderItemsByIds(base, ["c", "a", "d", "b"]);
    expect(res.changed).toBe(true);
    expect(res.items.map((x) => x.id)).toEqual(["c", "a", "d", "b"]);
  });

  it("detects no-op orderings", () => {
    const res = reorderItemsByIds(base, ["a", "b", "c", "d"]);
    expect(res.changed).toBe(false);
    expect(res.items.map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("preserves untouched items in their exact original slots (active/depleted subset reorder)", () => {
    const mixed = [
      { id: "a1", zone: "active" },
      { id: "d1", zone: "depleted" },
      { id: "a2", zone: "active" },
      { id: "d2", zone: "depleted" },
      { id: "a3", zone: "active" }
    ];
    // Reorder active pockets only: slots 0, 2, 4
    const resActive = reorderItemsByIds(mixed, ["a3", "a1", "a2"]);
    expect(resActive.changed).toBe(true);
    expect(resActive.items.map((x) => x.id)).toEqual(["a3", "d1", "a1", "d2", "a2"]);

    // Reorder depleted pockets only: slots 1, 3
    const resDepleted = reorderItemsByIds(resActive.items, ["d2", "d1"]);
    expect(resDepleted.changed).toBe(true);
    expect(resDepleted.items.map((x) => x.id)).toEqual(["a3", "d2", "a1", "d1", "a2"]);
  });

  it("ignores unknown or duplicate IDs safely", () => {
    const res = reorderItemsByIds(base, ["d", "unknown", "d", "b"]);
    expect(res.changed).toBe(true);
    expect(res.items.map((x) => x.id)).toEqual(["a", "d", "c", "b"]);

    const single = reorderItemsByIds(base, ["a", "unknown"]);
    expect(single.changed).toBe(false);
    expect(single.items.map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
  });
});

describe("computeDragDropIndex", () => {
  it("handles single-column drag up, down, top, bottom, and dead zone", () => {
    const list: DragSlotRect[] = [
      { id: "a", left: 0, top: 0, width: 300, height: 80, isPlaceholder: false },
      { id: "b", left: 0, top: 88, width: 300, height: 80, isPlaceholder: true },
      { id: "c", left: 0, top: 176, width: 300, height: 80, isPlaceholder: false }
    ];

    expect(
      computeDragDropIndex({ pointerX: 100, pointerY: 10, items: list, isMultiColumn: false })
    ).toBe(0);
    expect(
      computeDragDropIndex({ pointerX: 100, pointerY: 120, items: list, isMultiColumn: false })
    ).toBe(1);
    expect(
      computeDragDropIndex({ pointerX: 100, pointerY: 225, items: list, isMultiColumn: false })
    ).toBe(2);
    expect(
      computeDragDropIndex({ pointerX: 100, pointerY: 400, items: list, isMultiColumn: false })
    ).toBe(2);
  });

  it("handles multi-column 2x2 grid hit tests, gutters, and edge clamping", () => {
    const grid: DragSlotRect[] = [
      { id: "a", left: 0, top: 0, width: 200, height: 80, isPlaceholder: true },
      { id: "b", left: 210, top: 0, width: 200, height: 80, isPlaceholder: false },
      { id: "c", left: 0, top: 90, width: 200, height: 80, isPlaceholder: false },
      { id: "d", left: 210, top: 90, width: 200, height: 80, isPlaceholder: false }
    ];

    // Inside card B
    expect(
      computeDragDropIndex({ pointerX: 300, pointerY: 40, items: grid, isMultiColumn: true })
    ).toBe(1);
    // Inside card D
    expect(
      computeDragDropIndex({ pointerX: 300, pointerY: 130, items: grid, isMultiColumn: true })
    ).toBe(3);
    // In vertical gutter between A and B -> stays at placeholder
    expect(
      computeDragDropIndex({ pointerX: 205, pointerY: 40, items: grid, isMultiColumn: true })
    ).toBe(0);
    // Above top row, aligned with B
    expect(
      computeDragDropIndex({ pointerX: 310, pointerY: -20, items: grid, isMultiColumn: true })
    ).toBe(1);
    // Below bottom row, past D center
    expect(
      computeDragDropIndex({ pointerX: 380, pointerY: 250, items: grid, isMultiColumn: true })
    ).toBe(3);
  });
});

describe("computeAutoScrollVelocity", () => {
  it("returns 0 inside dead zone and ramps quadratically near/past edges", () => {
    expect(computeAutoScrollVelocity(300, 100, 500, 60, 500)).toBe(0);
    expect(computeAutoScrollVelocity(160, 100, 500, 60, 500)).toBe(0);
    expect(computeAutoScrollVelocity(440, 100, 500, 60, 500)).toBe(0);

    const topMild = computeAutoScrollVelocity(130, 100, 500, 60, 500);
    const topEdge = computeAutoScrollVelocity(100, 100, 500, 60, 500);
    expect(topMild).toBeLessThan(0);
    expect(topEdge).toBeCloseTo(-500, 6);
    expect(topEdge).toBeLessThan(topMild);

    const bottomMild = computeAutoScrollVelocity(470, 100, 500, 60, 500);
    const bottomEdge = computeAutoScrollVelocity(500, 100, 500, 60, 500);
    expect(bottomMild).toBeGreaterThan(0);
    expect(bottomEdge).toBeCloseTo(500, 6);
    expect(bottomEdge).toBeGreaterThan(bottomMild);
  });
});
