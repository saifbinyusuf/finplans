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
  /** Visual density class driven by share AND rendered tile dimensions. */
  size: TreemapSize;
  /** True when a shallow wide tile should place its name and percentage side by side. */
  wide: boolean;
  /** True for the merged "Other"/"Others" bucket. */
  isOther: boolean;
  /** Direct amount tagged explicitly as `otherId` (before absorbing `< minShare` items). */
  directOtherValue: MinorUnits;
  /** Overflow/tiny buckets absorbed into this tile, sorted descending by value. */
  mergedItems: ReadonlyArray<{ id: string; name: string; value: MinorUnits }>;
  /** Names of overflow/tiny buckets absorbed into this tile (empty for non-other tiles). */
  mergedNames: string[];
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
  /** Buckets strictly below this share of total are merged into "Other"/"Others" (default 3%). */
  minShare?: number;
  /**
   * Minimum visual area share for kept tiles so small categories stay readable on mobile
   * (default 0.10; 2-tile splits floor at 0.18). Pass `0` for strict mathematical area proportionality.
   */
  minVisualShare?: number;
  /** Maximum tiles including "Other" (default 7). */
  maxTiles?: number;
  /** Virtual layout width; default 70 (portrait) produces horizontal-first readable bars. */
  width?: number;
  /** Virtual layout height (default 100). */
  height?: number;
  /** Expected rendered map width in px used for tile label density classification (default 296). */
  refWidth?: number;
  /** Expected rendered map height in px used for tile label density classification (default 246). */
  refHeight?: number;
  /** Label used for the merged bucket (default "Other"). */
  otherLabel?: string;
  /** Optional input ID that always merges into the `isOther` bucket alongside tiny/overflow items. */
  otherId?: string;
}

export const TREEMAP_OTHER_ID = "__other__";

interface Slot {
  source: TreemapInput;
  isOther: boolean;
  directOtherValue: MinorUnits;
  mergedItems: ReadonlyArray<{ id: string; name: string; value: MinorUnits }>;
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

    if (cw > ch) {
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

// Worst-case narrow phone map dimensions (360px viewport minus page + card padding)
const REF_MAP_WIDTH = 296;
const REF_MAP_HEIGHT = 246;
const TILE_GUTTER = 6;

/** Chooses tile text density from both share and expected inner pixel dimensions. */
function classifyTileLayout(
  share: number,
  wPct: number,
  hPct: number,
  refWidth = REF_MAP_WIDTH,
  refHeight = REF_MAP_HEIGHT
): { size: TreemapSize; wide: boolean } {
  const tileW = (wPct / 100) * refWidth - TILE_GUTTER;
  const tileH = (hPct / 100) * refHeight - TILE_GUTTER;

  if (share >= 0.2 && tileH >= 90 && tileW >= 96) {
    return { size: "lg", wide: false };
  }
  if (share >= 0.1 && tileH >= 70 && tileW >= 78) {
    return { size: "md", wide: false };
  }
  if (tileH >= 42 && tileW >= 46) {
    return { size: "sm", wide: false };
  }
  if (tileH >= 24 && tileW >= 74) {
    return { size: "sm", wide: true };
  }
  return { size: "xs", wide: false };
}

/** Formats a share (0..1) as a whole-percent label, using `<1%` for tiny shares and avoiding `100%` for partial totals. */
export function formatSharePercent(share: number): string {
  const pct = share * 100;
  if (pct > 0 && pct < 1) {
    return "<1%";
  }
  if (share < 1 && Math.round(pct) >= 100) {
    return "99%";
  }
  return `${Math.round(pct)}%`;
}

/**
 * Water-filling visual floor: raises tiny tiles to a comfortable readable share
 * while proportionally rescaling larger tiles so all visual shares still sum to 1.
 */
export function computeVisualShares(shares: number[], baseFloor: number): number[] {
  const n = shares.length;
  if (n <= 1 || baseFloor <= 0) {
    return shares.slice();
  }

  const effectiveFloor = n === 2 ? Math.max(baseFloor, 0.18) : Math.min(baseFloor, 0.52 / n);
  const visual = shares.slice();
  const locked = new Array<boolean>(n).fill(false);

  for (let pass = 0; pass < n; pass++) {
    let lockedSum = 0;
    let freeSum = 0;
    for (let i = 0; i < n; i++) {
      if (locked[i]) {
        lockedSum += visual[i] ?? 0;
      } else {
        freeSum += shares[i] ?? 0;
      }
    }
    const rem = Math.max(0, 1 - lockedSum);
    let newlyLocked = false;
    for (let i = 0; i < n; i++) {
      if (locked[i]) {
        continue;
      }
      const raw = shares[i] ?? 0;
      const scaled = freeSum > 0 ? (raw / freeSum) * rem : rem / n;
      if (scaled < effectiveFloor - 1e-9) {
        visual[i] = effectiveFloor;
        locked[i] = true;
        newlyLocked = true;
      } else {
        visual[i] = scaled;
      }
    }
    if (!newlyLocked) {
      break;
    }
  }

  return visual;
}

/**
 * Builds a visibility-first treemap (horizontal-first layout with a comfortable visual floor
 * for tiles `>= minShare`). Buckets strictly below `minShare` (default 3%) merge into "Other"/"Others".
 * Real percentages and exact amounts are always preserved on labels.
 * Pass `minVisualShare: 0` for strict mathematical area proportionality.
 */
export function buildExpenseTreemap(
  inputs: TreemapInput[],
  options: TreemapOptions = {}
): TreemapResult {
  const minShare = options.minShare ?? 0.03;
  const minVisualShare = options.minVisualShare ?? 0.1;
  const maxTiles = Math.max(2, options.maxTiles ?? 7);
  const width = options.width ?? 70;
  const height = options.height ?? 100;
  const refWidth = options.refWidth ?? REF_MAP_WIDTH;
  const refHeight = options.refHeight ?? REF_MAP_HEIGHT;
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
  const overflowMerged: TreemapInput[] = [];
  let explicitOther: TreemapInput | null = null;
  let nonOtherIndex = 0;

  for (const item of positive) {
    if (otherId !== undefined && item.id === otherId) {
      explicitOther = item;
      continue;
    }
    const tooSmall = item.value / total < minShare;
    const overflow = nonOtherIndex >= maxTiles - 1;
    nonOtherIndex += 1;
    if (tooSmall || overflow) {
      overflowMerged.push(item);
    } else {
      kept.push(item);
    }
  }

  // Only avoid renaming a lone >= minShare overflow item when no explicit other bucket exists.
  const loneOverflow = overflowMerged.length === 1 ? overflowMerged[0] : undefined;
  if (explicitOther === null && loneOverflow && loneOverflow.value / total >= minShare) {
    kept.push(loneOverflow);
    overflowMerged.length = 0;
  }

  const slots: Slot[] = kept.map((source) => ({
    source,
    isOther: false,
    directOtherValue: 0,
    mergedItems: [],
    area: 0
  }));
  if (explicitOther !== null || overflowMerged.length > 0) {
    const directOtherValue = explicitOther?.value ?? 0;
    const overflowValue = overflowMerged.reduce((sum, item) => sum + item.value, 0);
    const otherValue = directOtherValue + overflowValue;
    const mergedItems = overflowMerged.map((item) => ({
      id: item.id,
      name: item.name,
      value: item.value
    }));
    slots.push({
      source: { id: otherId ?? TREEMAP_OTHER_ID, name: otherLabel, value: otherValue },
      isOther: true,
      directOtherValue,
      mergedItems,
      area: 0
    });
  }

  // "Other" is positioned by real value like everything else, then areas get optional visual flooring.
  slots.sort((a, b) => b.source.value - a.source.value);
  const realShares = slots.map((slot) => slot.source.value / total);
  const visualShares = computeVisualShares(realShares, minVisualShare);
  const boxArea = width * height;
  slots.forEach((slot, i) => {
    slot.area = (visualShares[i] ?? 0) * boxArea;
  });

  const placed = squarify(slots, 0, 0, width, height);
  let rank = 0;
  const tiles: TreemapTile[] = placed.map(({ slot, x, y, w, h }) => {
    const share = slot.source.value / total;
    const wPct = (w / width) * 100;
    const hPct = (h / height) * 100;
    const layout = classifyTileLayout(share, wPct, hPct, refWidth, refHeight);
    return {
      id: slot.source.id,
      name: slot.source.name,
      value: slot.source.value,
      share,
      percentLabel: formatSharePercent(share),
      size: layout.size,
      wide: layout.wide,
      isOther: slot.isOther,
      directOtherValue: slot.directOtherValue,
      mergedItems: slot.mergedItems,
      mergedNames: slot.mergedItems.map((item) => item.name),
      rank: slot.isOther ? -1 : rank++,
      x: (x / width) * 100,
      y: (y / height) * 100,
      w: wPct,
      h: hPct
    };
  });

  return { total, tiles };
}
