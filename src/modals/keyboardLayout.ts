import { Platform, setIcon } from "obsidian";
import { isHTMLElement } from "../dom";
import { computeKeyboardMetrics, shouldResetBaseline } from "../logic/keyboard";

const FALLBACK_GRACE_MS = 300;
const BLUR_DEBOUNCE_MS = 80;
const SETTLE_QUIET_MS = 90;
const SETTLE_MAX_MS = 380;
const RESETTLE_WINDOW_MS = 450;

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "button",
  "submit",
  "reset",
  "range",
  "file"
]);

const WATCHED_SELECTOR = ".finplans-container, .finplans-modal-container";

export interface KeyboardStateSnapshot {
  measured: boolean;
  inFallback: boolean;
  visibleHeight: number;
  vvOffsetTop: number;
  overlayInset: number;
}

let baselineHeight = 0;
let lastViewportWidth = 0;
let modalFormSeq = 0;

/** Generates a unique HTML form id for associating pinned footer submit buttons. */
export function nextModalFormId(prefix: string): string {
  modalFormSeq += 1;
  return `${prefix}-${modalFormSeq}`;
}

export interface ModalHeaderMetaOptions {
  primaryText: string;
  primaryNegative?: boolean;
  secondaryText?: string;
}

export interface ModalHeaderActionOptions {
  ariaLabel: string;
  icon?: string;
  onClick: (evt: MouseEvent) => void;
}

/**
 * Adds or updates a compact subtitle line inside a modal's `titleEl`
 * (displayed on mobile to free vertical space inside the modal body).
 */
export function setModalHeaderSubtitle(
  titleEl: HTMLElement,
  meta: ModalHeaderMetaOptions
): void {
  const existing = titleEl.querySelector<HTMLElement>(".finplans-modal-title-sub");
  const subEl = existing ?? titleEl.createDiv({ cls: "finplans-modal-title-sub" });
  subEl.empty();

  subEl.createSpan({
    cls: meta.primaryNegative
      ? "finplans-modal-title-sub-primary is-negative"
      : "finplans-modal-title-sub-primary",
    text: meta.primaryText
  });

  if (meta.secondaryText) {
    subEl.createSpan({
      cls: "finplans-modal-title-sub-sep",
      text: "·",
      attr: { "aria-hidden": "true" }
    });
    subEl.createSpan({
      cls: "finplans-modal-title-sub-secondary",
      text: meta.secondaryText
    });
  }
}

/**
 * Places a secondary options button (default `⋮`) at the start of a modal header
 * on mobile, opposite the close button. Call `.remove()` on the returned element in `onClose()`.
 */
export function attachModalHeaderMoreButton(
  modalEl: HTMLElement,
  options: ModalHeaderActionOptions
): HTMLButtonElement {
  modalEl.querySelector(".finplans-modal-header-more-btn")?.remove();
  const btn = modalEl.createEl("button", {
    cls: "finplans-icon-btn finplans-modal-header-more-btn",
    attr: {
      type: "button",
      "aria-label": options.ariaLabel
    }
  });
  setIcon(btn, options.icon ?? "more-vertical");
  btn.addEventListener("click", options.onClick);
  modalEl.insertBefore(btn, modalEl.firstChild);
  return btn;
}

/** Creates a pinned footer outside the scrolling modal body with an error slot and submit button. */
export function createPinnedModalFooter(
  contentEl: HTMLElement,
  formId: string,
  submitLabel: string
): { footerEl: HTMLElement; errorEl: HTMLElement; submitBtn: HTMLButtonElement } {
  const footerEl = contentEl.createDiv({ cls: "finplans-modal-footer" });
  const errorEl = footerEl.createDiv({
    cls: "finplans-form-error",
    attr: { "aria-live": "polite" }
  });
  const actions = footerEl.createDiv({ cls: "finplans-modal-actions" });
  const submitBtn = actions.createEl("button", {
    cls: "mod-cta finplans-btn-primary",
    text: submitLabel,
    attr: { type: "submit", form: formId }
  });
  return { footerEl, errorEl, submitBtn };
}

function isMobileEnv(doc: Document): boolean {
  return Platform.isMobile || doc.body.hasClass("is-mobile");
}

function isTextEntry(el: Element | null): boolean {
  if (!el) {
    return false;
  }
  if (el.tagName === "TEXTAREA") {
    return true;
  }
  if (el.tagName !== "INPUT") {
    return false;
  }
  const type = (el.getAttribute("type") ?? "text").toLowerCase();
  return !NON_TEXT_INPUT_TYPES.has(type);
}

function clearTargetState(targetEl: HTMLElement): void {
  targetEl.removeClass("is-keyboard-open");
  targetEl.removeClass("is-keyboard-measured");
  targetEl.removeClass("is-keyboard-fallback");
  targetEl.setCssProps({
    "--finplans-kb-inset": "",
    "--finplans-kb-height": "",
    "--finplans-vvh": ""
  });
}

function parseInsetPx(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed.endsWith("px")) {
    return null;
  }
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Shared mobile keyboard tracker for both `FinPlansView` and modals.
 * Updates `is-keyboard-open`, `is-keyboard-measured`, `is-keyboard-fallback`,
 * and `--finplans-kb-inset`, `--finplans-kb-height`, `--finplans-vvh` on `targetEl`.
 * Returns a cleanup function that removes listeners, classes, and CSS custom properties.
 */
export function watchKeyboard(targetEl: HTMLElement): () => void {
  const doc = targetEl.doc;
  const win = targetEl.win;
  const vv = win.visualViewport;
  let keyboardSeenOpen = false;
  let inFallback = false;
  let fallbackTimer: number | null = null;
  let blurTimer: number | null = null;
  let cleanedUp = false;
  let everConnected = targetEl.isConnected;

  const clearFallbackTimer = (): void => {
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  };

  const clearBlurTimer = (): void => {
    if (blurTimer !== null) {
      window.clearTimeout(blurTimer);
      blurTimer = null;
    }
  };

  const applyMetrics = (): void => {
    if (cleanedUp) {
      return;
    }
    if (!targetEl.isConnected) {
      if (everConnected) {
        cleanup();
      }
      return;
    }
    everConnected = true;

    if (!isMobileEnv(doc)) {
      clearFallbackTimer();
      inFallback = false;
      keyboardSeenOpen = false;
      clearTargetState(targetEl);
      return;
    }

    const winWidth = win.innerWidth;
    if (shouldResetBaseline(lastViewportWidth, winWidth)) {
      baselineHeight = 0;
      keyboardSeenOpen = false;
      inFallback = false;
      clearFallbackTimer();
    }
    lastViewportWidth = winWidth;

    const active = doc.activeElement;
    const hasTextFocus = isTextEntry(active) && targetEl.contains(active);
    const rect = targetEl.getBoundingClientRect();
    const vvHeight = vv?.height ?? win.innerHeight;
    const vvOffsetTop = vv?.offsetTop ?? 0;

    const metrics = computeKeyboardMetrics({
      baselineHeight,
      innerHeight: win.innerHeight,
      vvHeight,
      vvOffsetTop,
      containerBottom: rect.bottom,
      hasTextFocus,
      keyboardSeenOpen
    });

    baselineHeight = metrics.baselineHeight;
    keyboardSeenOpen = metrics.keyboardSeenOpen;

    if (metrics.measured || !metrics.isOpen) {
      clearFallbackTimer();
      inFallback = false;
    } else if (!inFallback && fallbackTimer === null) {
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = null;
        if (cleanedUp || !targetEl.isConnected) {
          return;
        }
        const currentActive = doc.activeElement;
        const stillFocused = isTextEntry(currentActive) && targetEl.contains(currentActive);
        if (!stillFocused) {
          return;
        }
        const currentVvHeight = vv?.height ?? win.innerHeight;
        const currentOffsetTop = vv?.offsetTop ?? 0;
        const currentRect = targetEl.getBoundingClientRect();
        const check = computeKeyboardMetrics({
          baselineHeight,
          innerHeight: win.innerHeight,
          vvHeight: currentVvHeight,
          vvOffsetTop: currentOffsetTop,
          containerBottom: currentRect.bottom,
          hasTextFocus: stillFocused,
          keyboardSeenOpen
        });
        if (!check.measured && check.isOpen) {
          inFallback = true;
          applyMetrics();
        }
      }, FALLBACK_GRACE_MS);
    }

    targetEl.toggleClass("is-keyboard-open", metrics.isOpen);
    targetEl.toggleClass("is-keyboard-measured", metrics.isOpen && metrics.measured);
    targetEl.toggleClass(
      "is-keyboard-fallback",
      metrics.isOpen && !metrics.measured && inFallback
    );

    targetEl.setCssProps({
      "--finplans-kb-inset": `${metrics.overlayInset}px`,
      "--finplans-kb-height": `${metrics.keyboardHeight}px`,
      "--finplans-vvh": `${metrics.visibleHeight}px`
    });
  };

  const onViewportChange = (): void => {
    applyMetrics();
  };

  const onFocusIn = (): void => {
    clearBlurTimer();
    applyMetrics();
  };

  const onFocusOut = (): void => {
    clearBlurTimer();
    blurTimer = window.setTimeout(() => {
      blurTimer = null;
      applyMetrics();
    }, BLUR_DEBOUNCE_MS);
  };

  const cleanup = (): void => {
    if (cleanedUp) {
      return;
    }
    cleanedUp = true;
    clearBlurTimer();
    clearFallbackTimer();
    vv?.removeEventListener("resize", onViewportChange);
    vv?.removeEventListener("scroll", onViewportChange);
    win.removeEventListener("resize", onViewportChange);
    targetEl.removeEventListener("focusin", onFocusIn);
    targetEl.removeEventListener("focusout", onFocusOut);
    clearTargetState(targetEl);
  };

  vv?.addEventListener("resize", onViewportChange);
  vv?.addEventListener("scroll", onViewportChange);
  win.addEventListener("resize", onViewportChange);
  targetEl.addEventListener("focusin", onFocusIn);
  targetEl.addEventListener("focusout", onFocusOut);

  // Autofocus may already have occurred before listeners were attached.
  applyMetrics();

  return cleanup;
}

/** Attaches shared mobile keyboard-aware layout tracking to a modal container. */
export function attachKeyboardAwareLayout(containerEl: HTMLElement): () => void {
  containerEl.addClass("finplans-modal-input");
  return watchKeyboard(containerEl);
}

/** Returns a live snapshot of keyboard state for the closest watched ancestor of `el`. */
export function getKeyboardSnapshot(el: HTMLElement): KeyboardStateSnapshot {
  const host = el.closest(WATCHED_SELECTOR);
  const measured = host !== null && host.hasClass("is-keyboard-measured");
  const inFallback = host !== null && host.hasClass("is-keyboard-fallback");
  const win = el.win;
  const vv = win.visualViewport;
  const visibleHeight = Math.round(vv?.height ?? win.innerHeight);
  const vvOffsetTop = Math.round(vv?.offsetTop ?? 0);

  let overlayInset = 0;
  if (isHTMLElement(host)) {
    const cssVal = parseInsetPx(host.getCssPropertyValue("--finplans-kb-inset"));
    if (cssVal !== null) {
      overlayInset = Math.max(0, Math.round(cssVal));
    } else {
      const rect = host.getBoundingClientRect();
      overlayInset = Math.max(0, Math.round(rect.bottom - (vvOffsetTop + visibleHeight)));
    }
  }

  return {
    measured,
    inFallback,
    visibleHeight,
    vvOffsetTop,
    overlayInset
  };
}

/**
 * Waits for the mobile keyboard animation to settle (and continues watching
 * briefly so decimal -> QWERTY height changes re-scroll the focused input),
 * then invokes `onSettled`.
 */
export function waitForKeyboardSettle(
  inputEl: HTMLElement,
  onSettled: (snapshot: KeyboardStateSnapshot) => void
): () => void {
  const host = inputEl.closest(WATCHED_SELECTOR);
  const alreadySettled =
    host !== null &&
    (host.hasClass("is-keyboard-measured") || host.hasClass("is-keyboard-fallback"));

  const win = inputEl.win;
  const vv = win.visualViewport;
  let cancelled = false;
  let listening = false;
  let rafId: number | null = null;
  let quietTimer: number | null = null;
  let fallbackTimer: number | null = null;
  let windowTimer: number | null = null;

  const stopListening = (): void => {
    if (!listening) {
      return;
    }
    listening = false;
    vv?.removeEventListener("resize", onChange);
    vv?.removeEventListener("scroll", onChange);
    win.removeEventListener("resize", onChange);
    if (windowTimer !== null) {
      window.clearTimeout(windowTimer);
      windowTimer = null;
    }
  };

  const invoke = (): void => {
    if (cancelled || !inputEl.isConnected || inputEl.doc.activeElement !== inputEl) {
      return;
    }
    const snapshot = getKeyboardSnapshot(inputEl);
    if (snapshot.measured && fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    onSettled(snapshot);
  };

  const onChange = (): void => {
    if (cancelled) {
      return;
    }
    if (quietTimer !== null) {
      window.clearTimeout(quietTimer);
    }
    quietTimer = window.setTimeout(() => {
      quietTimer = null;
      invoke();
    }, SETTLE_QUIET_MS);
  };

  listening = true;
  vv?.addEventListener("resize", onChange);
  vv?.addEventListener("scroll", onChange);
  win.addEventListener("resize", onChange);
  windowTimer = window.setTimeout(() => {
    windowTimer = null;
    stopListening();
  }, RESETTLE_WINDOW_MS);

  if (alreadySettled) {
    rafId = win.requestAnimationFrame(() => {
      rafId = null;
      invoke();
    });
  } else {
    fallbackTimer = window.setTimeout(() => {
      fallbackTimer = null;
      invoke();
    }, SETTLE_MAX_MS);
  }

  return () => {
    if (cancelled) {
      return;
    }
    cancelled = true;
    stopListening();
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (quietTimer !== null) {
      window.clearTimeout(quietTimer);
      quietTimer = null;
    }
    if (fallbackTimer !== null) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  };
}
