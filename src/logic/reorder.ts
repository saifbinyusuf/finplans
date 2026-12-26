/**
 * Reorders the subset of `items` whose IDs appear in `orderedVisibleIds` into
 * the exact slots those IDs already occupied, leaving every other item untouched.
 * This lets filtered or partitioned views (e.g. active vs depleted pockets)
 * reorder cleanly without losing hidden or sibling-zone positions.
 */
export function reorderItemsByIds<T extends { id: string }>(
  items: readonly T[],
  orderedVisibleIds: readonly string[]
): { items: T[]; changed: boolean } {
  const byId = new Map<string, T>();
  for (const item of items) {
    byId.set(item.id, item);
  }

  const seen = new Set<string>();
  const validOrderedIds: string[] = [];
  for (const id of orderedVisibleIds) {
    if (!seen.has(id) && byId.has(id)) {
      seen.add(id);
      validOrderedIds.push(id);
    }
  }

  if (validOrderedIds.length < 2) {
    return { items: [...items], changed: false };
  }

  const slots: number[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item && seen.has(item.id)) {
      slots.push(i);
    }
  }

  const next = [...items];
  let changed = false;
  for (let k = 0; k < slots.length; k++) {
    const slotIdx = slots[k];
    const targetId = validOrderedIds[k];
    if (slotIdx === undefined || targetId === undefined) {
      continue;
    }
    const replacement = byId.get(targetId);
    if (!replacement) {
      continue;
    }
    if (next[slotIdx]?.id !== replacement.id) {
      changed = true;
    }
    next[slotIdx] = replacement;
  }

  return { items: next, changed };
}

export interface DragSlotRect {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  isPlaceholder: boolean;
}

/**
 * Computes the destination slot index for an active drag from layout rectangles
 * (immune to in-flight CSS transform animations).
 */
export function computeDragDropIndex(params: {
  pointerX: number;
  pointerY: number;
  items: readonly DragSlotRect[];
  isMultiColumn: boolean;
}): number {
  const { pointerX, pointerY, items, isMultiColumn } = params;
  const placeholderIndex = items.findIndex((item) => item.isPlaceholder);
  if (placeholderIndex === -1 || items.length < 2) {
    return placeholderIndex;
  }

  if (!isMultiColumn) {
    const first = items[0];
    const last = items[items.length - 1];
    if (first && pointerY < first.top + first.height / 2) {
      return 0;
    }
    if (last && pointerY > last.top + last.height / 2) {
      return items.length - 1;
    }

    for (let i = 0; i < placeholderIndex; i++) {
      const item = items[i];
      if (!item || item.isPlaceholder) {
        continue;
      }
      if (pointerY < item.top + item.height / 2) {
        return i;
      }
    }

    for (let i = items.length - 1; i > placeholderIndex; i--) {
      const item = items[i];
      if (!item || item.isPlaceholder) {
        continue;
      }
      if (pointerY > item.top + item.height / 2) {
        return i;
      }
    }

    return placeholderIndex;
  }

  // Multi-column grid: direct hit test against non-placeholder rects first.
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || item.isPlaceholder) {
      continue;
    }
    if (
      pointerX >= item.left &&
      pointerX <= item.left + item.width &&
      pointerY >= item.top &&
      pointerY <= item.top + item.height
    ) {
      return i;
    }
  }

  let minTop = Number.POSITIVE_INFINITY;
  let maxBottom = Number.NEGATIVE_INFINITY;
  for (const item of items) {
    if (item.top < minTop) {
      minTop = item.top;
    }
    const bottom = item.top + item.height;
    if (bottom > maxBottom) {
      maxBottom = bottom;
    }
  }

  const rowTolerance = 12;

  if (pointerY < minTop) {
    let bestIdx = placeholderIndex;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || Math.abs(item.top - minTop) > rowTolerance) {
        continue;
      }
      const centerX = item.left + item.width / 2;
      const dist = Math.abs(pointerX - centerX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  if (pointerY > maxBottom) {
    const last = items[items.length - 1];
    if (last && pointerX > last.left + last.width / 2) {
      return items.length - 1;
    }
    let bestIdx = placeholderIndex;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || Math.abs(item.top + item.height - maxBottom) > rowTolerance) {
        continue;
      }
      const centerX = item.left + item.width / 2;
      const dist = Math.abs(pointerX - centerX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  return placeholderIndex;
}

/**
 * Computes auto-scroll velocity (px/s) while dragging near the top or bottom
 * edge of a scrollable container. Returns 0 inside the dead zone.
 */
export function computeAutoScrollVelocity(
  pointerY: number,
  containerTop: number,
  containerBottom: number,
  edgeZonePx: number,
  maxSpeedPxPerSec: number
): number {
  if (edgeZonePx <= 0 || maxSpeedPxPerSec <= 0 || containerBottom <= containerTop) {
    return 0;
  }

  const topThreshold = containerTop + edgeZonePx;
  const bottomThreshold = containerBottom - edgeZonePx;

  if (pointerY < topThreshold) {
    const raw = (topThreshold - pointerY) / edgeZonePx;
    const t = Math.min(1.5, Math.max(0, raw));
    return -(t * t) * maxSpeedPxPerSec;
  }

  if (pointerY > bottomThreshold) {
    const raw = (pointerY - bottomThreshold) / edgeZonePx;
    const t = Math.min(1.5, Math.max(0, raw));
    return t * t * maxSpeedPxPerSec;
  }

  return 0;
}
