import { isElement, isHTMLElement } from "../dom";
import {
  type DragSlotRect,
  computeAutoScrollVelocity,
  computeDragDropIndex
} from "../logic/reorder";

export interface DragReorderOptions {
  listEl: HTMLElement;
  scrollEl: HTMLElement | null;
  containerEl: HTMLElement;
  itemSelector: string;
  ignoreSelector: string;
  onDragStateChange?: (dragging: boolean) => void;
  onCommitOrder: (zone: string, orderedIds: string[]) => Promise<void>;
}

export interface DragReorderHandle {
  wasRecentlyDragged: () => boolean;
  destroy: () => void;
}

const TOUCH_HOLD_MS = 280;
const MOUSE_HOLD_MS = 220;
const MOUSE_MOVE_THRESHOLD_PX = 6;
const TOUCH_MOVE_CANCEL_PX = 10;
const MAX_AUTO_SCROLL_PX_PER_SEC = 560;
const CLICK_SUPPRESS_MS = 350;

interface MoveBeforeElement extends Element {
  moveBefore?: (node: Node, child: Node | null) => void;
}

function moveNodeBefore(parent: HTMLElement, node: Node, refNode: Node | null): void {
  const maybeMoveBefore = (parent as MoveBeforeElement).moveBefore;
  if (typeof maybeMoveBefore === "function") {
    try {
      maybeMoveBefore.call(parent, node, refNode);
      return;
    } catch {
      // Fall through to insertBefore when moveBefore fails on detached/incompatible nodes.
    }
  }
  parent.insertBefore(node, refNode);
}

/**
 * Attaches pointer-based drag-to-reorder to a list or CSS grid of cards.
 * Supports touch long-press (with scroll lock and edge auto-scroll) and desktop
 * mouse click-and-drag across single-column and multi-column layouts.
 */
export function attachDragReorder(options: DragReorderOptions): DragReorderHandle {
  const {
    listEl,
    scrollEl,
    containerEl,
    itemSelector,
    ignoreSelector,
    onDragStateChange,
    onCommitOrder
  } = options;

  const doc = listEl.doc;
  const win = listEl.win;

  let destroyed = false;
  let lastDragEndAt = 0;

  // Pending gesture state (before drag lifts)
  let pendingPointerId: number | null = null;
  let pendingPointerType = "";
  let pendingCard: HTMLElement | null = null;
  let pendingZone = "";
  let startClientX = 0;
  let startClientY = 0;
  let startScrollTop = 0;
  let holdTimer: number | null = null;

  // Active drag state (card is lifted)
  let activeDrag: {
    pointerId: number;
    pointerType: string;
    card: HTMLElement;
    cardId: string;
    zone: string;
    placeholder: HTMLElement;
    initialOrder: string[];
    zoneItems: HTMLElement[];
    isMultiColumn: boolean;
    grabClientX: number;
    grabClientY: number;
    startRect: DOMRect;
    cbLeft: number;
    cbTop: number;
    lastClientX: number;
    lastClientY: number;
    liftAnim: Animation | null;
    siblingAnims: Animation[];
    rafId: number | null;
    lastFrameTime: number;
    touchScrollBlocker: ((evt: TouchEvent) => void) | null;
    contextBlocker: ((evt: Event) => void) | null;
  } | null = null;

  const isReducedMotion = (): boolean =>
    win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  const getZoneCards = (zone: string): HTMLElement[] => {
    const nodes = listEl.querySelectorAll(itemSelector);
    const out: HTMLElement[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (isHTMLElement(node) && node.getAttribute("data-drag-zone") === zone) {
        out.push(node);
      }
    }
    return out;
  };

  const clearHoldTimer = (): void => {
    if (holdTimer !== null) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
    }
  };

  const detachPendingListeners = (): void => {
    doc.removeEventListener("pointermove", onPendingPointerMove);
    doc.removeEventListener("pointerup", onPendingPointerEnd);
    doc.removeEventListener("pointercancel", onPendingPointerEnd);
    scrollEl?.removeEventListener("scroll", onPendingScroll);
  };

  const cancelPending = (): void => {
    clearHoldTimer();
    detachPendingListeners();
    pendingPointerId = null;
    pendingPointerType = "";
    pendingCard = null;
    pendingZone = "";
  };

  const onPendingScroll = (): void => {
    if (scrollEl && Math.abs(scrollEl.scrollTop - startScrollTop) > 4) {
      cancelPending();
    }
  };

  const onPendingPointerMove = (evt: PointerEvent): void => {
    if (evt.pointerId !== pendingPointerId || !pendingCard) {
      return;
    }
    const dist = Math.hypot(evt.clientX - startClientX, evt.clientY - startClientY);
    if (pendingPointerType === "mouse") {
      if (dist >= MOUSE_MOVE_THRESHOLD_PX) {
        const card = pendingCard;
        const zone = pendingZone;
        const pid = evt.pointerId;
        const cx = evt.clientX;
        const cy = evt.clientY;
        const sx = startClientX;
        const sy = startClientY;
        cancelPending();
        beginDrag(card, zone, pid, "mouse", sx, sy, cx, cy);
      }
    } else if (dist > TOUCH_MOVE_CANCEL_PX) {
      cancelPending();
    }
  };

  const onPendingPointerEnd = (evt: PointerEvent): void => {
    if (evt.pointerId === pendingPointerId) {
      cancelPending();
    }
  };

  const onListPointerDown = (evt: PointerEvent): void => {
    if (destroyed || activeDrag !== null || pendingPointerId !== null) {
      return;
    }
    if (evt.pointerType === "mouse" && evt.button !== 0) {
      return;
    }
    if (!isElement(evt.target)) {
      return;
    }
    if (ignoreSelector && evt.target.closest(ignoreSelector) !== null) {
      return;
    }
    const card = evt.target.closest(itemSelector);
    if (!isHTMLElement(card) || !listEl.contains(card)) {
      return;
    }
    const dragId = card.getAttribute("data-drag-id");
    const zone = card.getAttribute("data-drag-zone") ?? "all";
    if (!dragId) {
      return;
    }
    if (getZoneCards(zone).length < 2) {
      return;
    }

    pendingPointerId = evt.pointerId;
    pendingPointerType = evt.pointerType;
    pendingCard = card;
    pendingZone = zone;
    startClientX = evt.clientX;
    startClientY = evt.clientY;
    startScrollTop = scrollEl?.scrollTop ?? 0;

    doc.addEventListener("pointermove", onPendingPointerMove);
    doc.addEventListener("pointerup", onPendingPointerEnd);
    doc.addEventListener("pointercancel", onPendingPointerEnd);
    scrollEl?.addEventListener("scroll", onPendingScroll, { passive: true });

    const holdMs = evt.pointerType === "mouse" ? MOUSE_HOLD_MS : TOUCH_HOLD_MS;
    holdTimer = window.setTimeout(() => {
      holdTimer = null;
      if (destroyed || !pendingCard || pendingPointerId === null) {
        return;
      }
      const heldCard = pendingCard;
      const heldZone = pendingZone;
      const heldPid = pendingPointerId;
      const heldType = pendingPointerType;
      const sx = startClientX;
      const sy = startClientY;
      cancelPending();
      beginDrag(heldCard, heldZone, heldPid, heldType, sx, sy, sx, sy);
    }, holdMs);
  };

  const updateDraggedPosition = (
    drag: NonNullable<typeof activeDrag>,
    clientX: number,
    clientY: number
  ): void => {
    const rawDx = clientX - drag.grabClientX;
    const dx = drag.isMultiColumn
      ? rawDx
      : Math.max(-12, Math.min(12, rawDx * 0.14));
    const dy = clientY - drag.grabClientY;

    const x = drag.startRect.left - drag.cbLeft + dx;
    const y = drag.startRect.top - drag.cbTop + dy;
    drag.card.setCssProps({
      "--drag-x": `${x}px`,
      "--drag-y": `${y}px`
    });
  };

  const collectZoneSlotNodes = (drag: NonNullable<typeof activeDrag>): HTMLElement[] => {
    const result: HTMLElement[] = [];
    const children = listEl.children;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (!isHTMLElement(child) || child === drag.card) {
        continue;
      }
      if (child === drag.placeholder) {
        result.push(child);
        continue;
      }
      if (
        child.matches(itemSelector) &&
        child.getAttribute("data-drag-zone") === drag.zone
      ) {
        result.push(child);
      }
    }
    return result;
  };

  const updateDropSlot = (drag: NonNullable<typeof activeDrag>): void => {
    const slotNodes = collectZoneSlotNodes(drag);
    const placeholderIndex = slotNodes.indexOf(drag.placeholder);
    if (placeholderIndex === -1 || slotNodes.length < 2) {
      return;
    }

    const listRect = listEl.getBoundingClientRect();
    const pointerX = drag.lastClientX - listRect.left - listEl.clientLeft;
    const pointerY = drag.lastClientY - listRect.top - listEl.clientTop;

    const rects: DragSlotRect[] = slotNodes.map((node) => ({
      id: node === drag.placeholder
        ? drag.cardId
        : (node.getAttribute("data-drag-id") ?? ""),
      left: node.offsetLeft,
      top: node.offsetTop,
      width: node.offsetWidth,
      height: node.offsetHeight,
      isPlaceholder: node === drag.placeholder
    }));

    const targetIdx = computeDragDropIndex({
      pointerX,
      pointerY,
      items: rects,
      isMultiColumn: drag.isMultiColumn
    });

    if (targetIdx === placeholderIndex || targetIdx < 0 || targetIdx >= slotNodes.length) {
      return;
    }

    const reduced = isReducedMotion();
    const siblings = slotNodes.filter((n) => n !== drag.placeholder);
    const beforeRects = new Map<HTMLElement, DOMRect>();
    if (!reduced) {
      for (const sibling of siblings) {
        beforeRects.set(sibling, sibling.getBoundingClientRect());
      }
      for (const anim of drag.siblingAnims) {
        anim.cancel();
      }
      drag.siblingAnims = [];
    }

    const targetNode = slotNodes[targetIdx];
    if (!targetNode) {
      return;
    }
    const refNode = targetIdx > placeholderIndex ? targetNode.nextSibling : targetNode;
    moveNodeBefore(listEl, drag.placeholder, refNode);

    if (!reduced) {
      for (const sibling of siblings) {
        const before = beforeRects.get(sibling);
        if (!before) {
          continue;
        }
        const after = sibling.getBoundingClientRect();
        const dx = before.left - after.left;
        const dy = before.top - after.top;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
          continue;
        }
        const anim = sibling.animate(
          [
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: "translate3d(0, 0, 0)" }
          ],
          {
            duration: 180,
            easing: "cubic-bezier(0.2, 0, 0, 1)"
          }
        );
        drag.siblingAnims.push(anim);
      }
    }
  };

  const stepAutoScroll = (now: number): void => {
    const drag = activeDrag;
    if (!drag || destroyed) {
      return;
    }

    const dt = drag.lastFrameTime > 0
      ? Math.min(0.05, Math.max(0, (now - drag.lastFrameTime) / 1000))
      : 0;
    drag.lastFrameTime = now;

    if (scrollEl && dt > 0) {
      const rect = scrollEl.getBoundingClientRect();
      const edgeZonePx = Math.min(72, rect.height * 0.25);
      const velocity = computeAutoScrollVelocity(
        drag.lastClientY,
        rect.top,
        rect.bottom,
        edgeZonePx,
        MAX_AUTO_SCROLL_PX_PER_SEC
      );
      if (velocity !== 0) {
        const prev = scrollEl.scrollTop;
        scrollEl.scrollTop = prev + velocity * dt;
        if (Math.abs(scrollEl.scrollTop - prev) > 0.25) {
          updateDropSlot(drag);
        }
      }
    }

    drag.rafId = win.requestAnimationFrame(stepAutoScroll);
  };

  const onActivePointerMove = (evt: PointerEvent): void => {
    const drag = activeDrag;
    if (!drag || evt.pointerId !== drag.pointerId) {
      return;
    }
    drag.lastClientX = evt.clientX;
    drag.lastClientY = evt.clientY;
    updateDraggedPosition(drag, evt.clientX, evt.clientY);
    updateDropSlot(drag);
  };

  const onActivePointerUp = (evt: PointerEvent): void => {
    if (activeDrag && evt.pointerId === activeDrag.pointerId) {
      endDrag(false);
    }
  };

  const onActivePointerCancel = (evt: PointerEvent): void => {
    if (activeDrag && evt.pointerId === activeDrag.pointerId) {
      endDrag(true);
    }
  };

  const onActiveKeyDown = (evt: KeyboardEvent): void => {
    if (activeDrag && evt.key === "Escape") {
      evt.preventDefault();
      endDrag(true);
    }
  };

  const onLostPointerCapture = (evt: PointerEvent): void => {
    const drag = activeDrag;
    if (!drag || evt.pointerId !== drag.pointerId) {
      return;
    }
    endDrag(false);
  };

  const beginDrag = (
    card: HTMLElement,
    zone: string,
    pointerId: number,
    pointerType: string,
    grabClientX: number,
    grabClientY: number,
    currentClientX: number,
    currentClientY: number
  ): void => {
    const cardId = card.getAttribute("data-drag-id");
    if (!cardId) {
      return;
    }

    const zoneItems = getZoneCards(zone);
    if (zoneItems.length < 2) {
      return;
    }

    // Finish any prior settle animation before measuring layout rects.
    const existingAnims = card.getAnimations?.() ?? [];
    for (const anim of existingAnims) {
      anim.finish();
    }

    const startRect = card.getBoundingClientRect();
    const minOffsetLeft = Math.min(...zoneItems.map((el) => el.offsetLeft));
    const maxOffsetLeft = Math.max(...zoneItems.map((el) => el.offsetLeft));
    const isMultiColumn = maxOffsetLeft - minOffsetLeft > 4;

    const initialOrder = zoneItems
      .map((el) => el.getAttribute("data-drag-id") ?? "")
      .filter(Boolean);

    const placeholder = listEl.createDiv({
      cls: "finplans-drag-placeholder",
      attr: { "aria-hidden": "true" }
    });
    placeholder.setCssProps({
      "--drag-h": `${startRect.height}px`
    });
    listEl.insertBefore(placeholder, card);

    // Calibrate containing block offset for `position: fixed` inside transformed ancestors.
    card.addClass("is-dragging", "is-dragging-measuring");
    card.setCssProps({
      "--drag-w": `${startRect.width}px`,
      "--drag-h": `${startRect.height}px`,
      "--drag-x": "0px",
      "--drag-y": "0px"
    });
    const cbRect = card.getBoundingClientRect();
    const cbLeft = cbRect.left;
    const cbTop = cbRect.top;
    card.removeClass("is-dragging-measuring");

    if (pointerType !== "mouse") {
      try {
        win.navigator.vibrate?.(12);
      } catch {
        // Ignore unsupported vibration APIs.
      }
    }

    let liftAnim: Animation | null = null;
    if (!isReducedMotion()) {
      liftAnim = card.animate(
        [{ scale: "1" }, { scale: "1.02" }],
        {
          duration: 140,
          easing: "ease-out"
        }
      );
    }

    const touchScrollBlocker = (evt: TouchEvent): void => {
      evt.preventDefault();
    };
    const contextBlocker = (evt: Event): void => {
      evt.preventDefault();
    };

    activeDrag = {
      pointerId,
      pointerType,
      card,
      cardId,
      zone,
      placeholder,
      initialOrder,
      zoneItems,
      isMultiColumn,
      grabClientX,
      grabClientY,
      startRect,
      cbLeft,
      cbTop,
      lastClientX: currentClientX,
      lastClientY: currentClientY,
      liftAnim,
      siblingAnims: [],
      rafId: null,
      lastFrameTime: 0,
      touchScrollBlocker,
      contextBlocker
    };

    containerEl.addClass("finplans-is-dragging");
    updateDraggedPosition(activeDrag, currentClientX, currentClientY);
    onDragStateChange?.(true);

    doc.addEventListener("pointermove", onActivePointerMove);
    doc.addEventListener("pointerup", onActivePointerUp);
    doc.addEventListener("pointercancel", onActivePointerCancel);
    doc.addEventListener("keydown", onActiveKeyDown);
    card.addEventListener("lostpointercapture", onLostPointerCapture);

    if (pointerType !== "mouse") {
      doc.addEventListener("touchmove", touchScrollBlocker, { passive: false });
      doc.addEventListener("contextmenu", contextBlocker, { capture: true });
    }

    try {
      card.setPointerCapture(pointerId);
    } catch {
      // Ignore synthetic/unsupported pointer capture errors.
    }

    if (pointerType === "mouse" && (currentClientX !== grabClientX || currentClientY !== grabClientY)) {
      updateDropSlot(activeDrag);
    }

    activeDrag.rafId = win.requestAnimationFrame(stepAutoScroll);
  };

  const endDrag = (cancelled: boolean, skipCommit = false): void => {
    const drag = activeDrag;
    if (!drag) {
      return;
    }
    activeDrag = null;

    if (drag.rafId !== null) {
      win.cancelAnimationFrame(drag.rafId);
      drag.rafId = null;
    }
    drag.liftAnim?.cancel();
    for (const anim of drag.siblingAnims) {
      anim.cancel();
    }

    doc.removeEventListener("pointermove", onActivePointerMove);
    doc.removeEventListener("pointerup", onActivePointerUp);
    doc.removeEventListener("pointercancel", onActivePointerCancel);
    doc.removeEventListener("keydown", onActiveKeyDown);
    drag.card.removeEventListener("lostpointercapture", onLostPointerCapture);

    if (drag.touchScrollBlocker) {
      doc.removeEventListener("touchmove", drag.touchScrollBlocker);
    }
    if (drag.contextBlocker) {
      doc.removeEventListener("contextmenu", drag.contextBlocker, { capture: true });
    }

    try {
      if (drag.card.hasPointerCapture(drag.pointerId)) {
        drag.card.releasePointerCapture(drag.pointerId);
      }
    } catch {
      // Ignore release failures.
    }

    const droppedRect = drag.card.getBoundingClientRect();

    if (cancelled) {
      const origIdx = drag.initialOrder.indexOf(drag.cardId);
      const nextId = origIdx >= 0 ? drag.initialOrder[origIdx + 1] : undefined;
      const prevId = origIdx > 0 ? drag.initialOrder[origIdx - 1] : undefined;
      const nextEl = nextId
        ? drag.zoneItems.find((el) => el.getAttribute("data-drag-id") === nextId)
        : undefined;
      const prevEl = prevId
        ? drag.zoneItems.find((el) => el.getAttribute("data-drag-id") === prevId)
        : undefined;
      if (nextEl && nextEl.parentNode === listEl) {
        moveNodeBefore(listEl, drag.card, nextEl);
      } else if (prevEl && prevEl.parentNode === listEl) {
        moveNodeBefore(listEl, drag.card, prevEl.nextSibling);
      } else {
        moveNodeBefore(listEl, drag.card, drag.placeholder);
      }
    } else {
      moveNodeBefore(listEl, drag.card, drag.placeholder);
    }
    drag.placeholder.remove();

    drag.card.removeClass("is-dragging", "is-dragging-measuring");
    drag.card.setCssProps({
      "--drag-w": "",
      "--drag-h": "",
      "--drag-x": "",
      "--drag-y": ""
    });
    containerEl.removeClass("finplans-is-dragging");

    lastDragEndAt = Date.now();
    onDragStateChange?.(false);

    if (!skipCommit && !isReducedMotion()) {
      const finalRect = drag.card.getBoundingClientRect();
      const dx = droppedRect.left - finalRect.left;
      const dy = droppedRect.top - finalRect.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        const settlingCard = drag.card;
        settlingCard.addClass("is-settling");
        const settleAnim = settlingCard.animate(
          [
            { transform: `translate3d(${dx}px, ${dy}px, 0)`, scale: "1.02" },
            { transform: "translate3d(0, 0, 0)", scale: "1" }
          ],
          {
            duration: 180,
            easing: "cubic-bezier(0.2, 0, 0, 1)"
          }
        );
        const clearSettling = (): void => {
          if (activeDrag?.card !== settlingCard) {
            settlingCard.removeClass("is-settling");
          }
        };
        settleAnim.onfinish = clearSettling;
        settleAnim.oncancel = clearSettling;
      }
    }

    if (!cancelled && !skipCommit) {
      const nextOrder = getZoneCards(drag.zone)
        .map((el) => el.getAttribute("data-drag-id") ?? "")
        .filter(Boolean);
      const changed =
        nextOrder.length === drag.initialOrder.length &&
        nextOrder.some((id, idx) => id !== drag.initialOrder[idx]);
      if (changed) {
        void onCommitOrder(drag.zone, nextOrder);
      }
    }
  };

  listEl.addEventListener("pointerdown", onListPointerDown);

  return {
    wasRecentlyDragged: () => Date.now() - lastDragEndAt < CLICK_SUPPRESS_MS,
    destroy: () => {
      destroyed = true;
      cancelPending();
      if (activeDrag) {
        endDrag(true, true);
      }
      listEl.removeEventListener("pointerdown", onListPointerDown);
    }
  };
}
