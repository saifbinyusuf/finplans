export const KEYBOARD_MIN_SHRINK_PX = 120;
export const ORIENTATION_WIDTH_DELTA_PX = 40;

export interface KeyboardMetricsInput {
  baselineHeight: number;
  innerHeight: number;
  vvHeight: number;
  vvOffsetTop: number;
  /** `targetEl.getBoundingClientRect().bottom`. Defaults to `innerHeight` when omitted or `<= 0`. */
  containerBottom?: number;
  hasTextFocus: boolean;
  keyboardSeenOpen: boolean;
}

export interface KeyboardMetrics {
  baselineHeight: number;
  visibleHeight: number;
  keyboardHeight: number;
  overlayInset: number;
  measured: boolean;
  isOpen: boolean;
  keyboardSeenOpen: boolean;
}

export interface ScrollIntoViewInput {
  scrollTop: number;
  containerTop: number;
  containerBottom: number;
  visibleTop: number;
  visibleBottom: number;
  targetTop: number;
  targetBottom: number;
  margin?: number;
}

/** Returns true when viewport width changed enough to indicate an orientation or window resize reset. */
export function shouldResetBaseline(prevWidth: number, nextWidth: number): boolean {
  return prevWidth > 0 && Math.abs(nextWidth - prevWidth) >= ORIENTATION_WIDTH_DELTA_PX;
}

/**
 * Computes mobile keyboard metrics from layout/visual viewport measurements and
 * the target container's bottom edge (not height, because views sit below headers).
 */
export function computeKeyboardMetrics(input: KeyboardMetricsInput): KeyboardMetrics {
  const innerH = Math.max(0, Math.round(input.innerHeight));
  const vvH = Math.max(0, Math.round(input.vvHeight));
  const offsetTop = Math.max(0, Math.round(input.vvOffsetTop));
  const baselineHeight = Math.max(Math.max(0, Math.round(input.baselineHeight)), innerH, vvH);

  const shrink = baselineHeight - vvH;
  const measured = shrink >= KEYBOARD_MIN_SHRINK_PX;
  const keyboardHeight = measured ? shrink : 0;

  const effectiveContainerBottom =
    input.containerBottom !== undefined && input.containerBottom > 0
      ? Math.round(input.containerBottom)
      : innerH;

  const overlayInset = measured
    ? Math.max(0, Math.round(effectiveContainerBottom - (offsetTop + vvH)))
    : 0;

  let isOpen: boolean;
  let keyboardSeenOpen: boolean;
  if (!input.hasTextFocus) {
    keyboardSeenOpen = false;
    isOpen = false;
  } else if (measured) {
    keyboardSeenOpen = true;
    isOpen = true;
  } else if (input.keyboardSeenOpen) {
    // Keyboard was observed open and has now closed (e.g. Android Back dismissed it while focused).
    keyboardSeenOpen = false;
    isOpen = false;
  } else {
    keyboardSeenOpen = false;
    isOpen = true;
  }

  return {
    baselineHeight,
    visibleHeight: vvH,
    keyboardHeight,
    overlayInset,
    measured,
    isOpen,
    keyboardSeenOpen
  };
}

/**
 * Calculates the minimum scrollTop needed to keep a target element visible inside
 * the intersection of its scroll container and the visible viewport.
 * Returns `null` when the target is already fully visible.
 */
export function computeScrollTargetTop(input: ScrollIntoViewInput): number | null {
  const margin = input.margin ?? 16;
  const viewTop = Math.max(input.containerTop, input.visibleTop) + margin;
  const viewBottom = Math.min(input.containerBottom, input.visibleBottom) - margin;

  if (viewBottom <= viewTop) {
    return Math.max(0, Math.round(input.scrollTop + (input.targetTop - viewTop)));
  }

  if (input.targetTop < viewTop) {
    return Math.max(0, Math.round(input.scrollTop + (input.targetTop - viewTop)));
  }

  if (input.targetBottom > viewBottom) {
    if (input.targetBottom - input.targetTop > viewBottom - viewTop) {
      return Math.max(0, Math.round(input.scrollTop + (input.targetTop - viewTop)));
    }
    return Math.max(0, Math.round(input.scrollTop + (input.targetBottom - viewBottom)));
  }

  return null;
}
