import type { MinorUnits } from "../types";

/** One spending bucket (a pocket) fed into the treemap. */
export interface TreemapInput {
  id: string;
  name: string;
  value: MinorUnits;
}

export type TreemapSize = "lg" | "md" | "sm" | "xs";

/** A laid-out treemap rectangle. `x`, `y`, `w`, `h` are percentages (0..100) of the map box. */
export interface TreemapTile {
  id: string;
  name: string;
  value: MinorUnits;
  /** Fraction of total spending, 0..1. */
  share: number;
  /** Rounded percentage label (`32%`, or `<1%`). */
  percentLabel: string;
  /** Visual density class driven by share (controls how much text fits). */
  size: TreemapSize;
  /** True for the merged "Other" bucket. */
  isOther: boolean;
  /** Rank among non-other tiles (0 = largest); used to pick a colour tone. */
  rank: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TreemapResult {
  total: MinorUnits;
  tiles: TreemapTile[];
}

export interface TreemapOptions {
  /** Buckets below this share of total are merged into "Other" (default 4%). */
  minShare?: number;
  /** Maximum tiles including "Other" (default 7). */
  maxTiles?: number;
  /** Virtual layout width; only the ratio to `height` matters (default 100). */
  width?: number;
  /** Virtual layout height (default 70). */
  height?: number;
  /** Label used for the merged bucket (default "Other"). */
  otherLabel?: string;
  /** Optional input ID that always merges into the `isOther` bucket alongside tiny/overflow items. */
  otherId?: string;
}

export const TREEMAP_OTHER_ID = "__other__";

interface Slot {
  source: TreemapInput;
  isOther: boolean;
  area: number;
}

interface Placed {
  slot: Slot;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Worst aspect ratio of a row of areas laid along a side of length `side`. */
function worstRatio(areas: number[], side: number): number {
  let sum = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = 0;
  for (const a of areas) {
    sum += a;
    min = Math.min(min, a);
    max = Math.max(max, a);
  }
  if (sum <= 0 || min <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  const s2 = side * side;
  return Math.max((s2 * max) / (sum * sum), (sum * sum) / (s2 * min));
}

/** Squarified treemap layout (Bruls et al.). Areas must sum to `w * h` and be sorted descending. */
function squarify(slots: Slot[], x: number, y: number, w: number, h: number): Placed[] {
  const placed: Placed[] = [];
  let rest = slots.slice();
  let cx = x;
  let cy = y;
  let cw = w;
  let ch = h;

  while (rest.length > 0) {
    const side = Math.min(cw, ch);
    const row: Slot[] = [];
    let rowAreas: number[] = [];

    for (const slot of rest) {
      const next = [...rowAreas, slot.area];
      if (row.length === 0 || worstRatio(next, side) <= worstRatio(rowAreas, side)) {
        row.push(slot);
        rowAreas = next;
      } else {
        break;
      }
    }
    rest = rest.slice(row.length);

    const rowArea = rowAreas.reduce((a, b) => a + b, 0);
    const isLast = rest.length === 0;

    if (cw >= ch) {
      // Column on the left, items stacked top-to-bottom.
      const colW = isLast ? cw : rowArea / ch;
      let oy = cy;
      row.forEach((slot, i) => {
        const itemH = i === row.length - 1 ? cy + ch - oy : (slot.area / rowArea) * ch;
        placed.push({ slot, x: cx, y: oy, w: colW, h: itemH });
        oy += itemH;
      });
      cx += colW;
      cw -= colW;
    } else {
      // Row on top, items placed left-to-right.
      const rowH = isLast ? ch : rowArea / cw;
      let ox = cx;
      row.forEach((slot, i) => {
        const itemW = i === row.length - 1 ? cx + cw - ox : (slot.area / rowArea) * cw;
        placed.push({ slot, x: ox, y: cy, w: itemW, h: rowH });
        ox += itemW;
      });
      cy += rowH;
      ch -= rowH;
    }
  }

  return placed;
}

function classifySize(share: number): TreemapSize {
  if (share >= 0.2) {
    return "lg";
  }
  if (share >= 0.1) {
    return "md";
  }
  if (share >= 0.03) {
    return "sm";
  }
  return "xs";
}

/** Formats a share (0..1) as a whole-percent label, using `<1%` for tiny shares. */
export function formatSharePercent(share: number): string {
  const pct = share * 100;
  if (pct > 0 && pct < 1) {
    return "<1%";
  }
  return `${Math.round(pct)}%`;
}

/**
 * Builds a proportional treemap: each tile's area is its share of total spending.
 * Buckets with no spending are dropped; small buckets are merged into "Other".
 * Rectangles are returned as percentages of the map box, so any container whose
 * aspect ratio roughly matches `width:height` keeps true area proportions
 * (axis scaling preserves area ratios in any case).
 */
export function buildExpenseTreemap(
  inputs: TreemapInput[],
  options: TreemapOptions = {}
): TreemapResult {
  const minShare = options.minShare ?? 0.04;
  const maxTiles = Math.max(2, options.maxTiles ?? 7);
  const width = options.width ?? 100;
  const height = options.height ?? 70;
  const otherLabel = options.otherLabel ?? "Other";
  const otherId = options.otherId;

  const positive = inputs
    .filter((item) => item.value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));

  const total = positive.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) {
    return { total: 0, tiles: [] };
  }

  const kept: TreemapInput[] = [];
  const merged: TreemapInput[] = [];
  let nonOtherIndex = 0;
  for (const item of positive) {
    if (otherId !== undefined && item.id === otherId) {
      merged.push(item);
      continue;
    }
    const tooSmall = item.value / total < minShare;
    const overflow = nonOtherIndex >= maxTiles - 1;
    nonOtherIndex += 1;
    if (tooSmall || overflow) {
      merged.push(item);
    } else {
      kept.push(item);
    }
  }

  // A lone leftover keeps its own name; explicit `otherId` entries stay marked as "Other".
  const lone = merged.length === 1 ? merged[0] : undefined;
  if (lone && (otherId === undefined || lone.id !== otherId)) {
    kept.push(lone);
    merged.length = 0;
  }

  const slots: Slot[] = kept.map((source) => ({ source, isOther: false, area: 0 }));
  if (merged.length > 0) {
    const otherValue = merged.reduce((sum, item) => sum + item.value, 0);
    slots.push({
      source: { id: otherId ?? TREEMAP_OTHER_ID, name: otherLabel, value: otherValue },
      isOther: true,
      area: 0
    });
  }

  // "Other" is positioned by value like everything else, so re-sort for squarify.
  slots.sort((a, b) => b.source.value - a.source.value);
  const boxArea = width * height;
  for (const slot of slots) {
    slot.area = (slot.source.value / total) * boxArea;
  }

  const placed = squarify(slots, 0, 0, width, height);
  let rank = 0;
  const tiles: TreemapTile[] = placed.map(({ slot, x, y, w, h }) => {
    const share = slot.source.value / total;
    return {
      id: slot.source.id,
      name: slot.source.name,
      value: slot.source.value,
      share,
      percentLabel: formatSharePercent(share),
      size: classifySize(share),
      isOther: slot.isOther,
      rank: slot.isOther ? -1 : rank++,
      x: (x / width) * 100,
      y: (y / height) * 100,
      w: (w / width) * 100,
      h: (h / height) * 100
    };
  });

  return { total, tiles };
}
