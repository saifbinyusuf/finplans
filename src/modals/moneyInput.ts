import { computeScrollTargetTop } from "../logic/keyboard";
import { expandMoneyShorthand } from "../logic/money";
import { waitForKeyboardSettle } from "./keyboardLayout";

/**
 * Scrolls an input's containing field into the visible area of its scroll
 * container once the mobile on-screen keyboard settles.
 */
export function attachKeyboardSafeFocus(
  input: HTMLElement,
  scrollTarget?: HTMLElement
): void {
  let cancelPending: (() => void) | null = null;

  input.addEventListener("focus", () => {
    cancelPending?.();
    cancelPending = waitForKeyboardSettle(input, (snapshot) => {
      cancelPending = null;
      if (!input.isConnected || input.doc.activeElement !== input) {
        return;
      }

      const target =
        scrollTarget ??
        input.closest(".finplans-field, .finplans-setup-row, .finplans-setting-row") ??
        input;
      const scrollContainer = input.closest(
        ".finplans-scroll, .finplans-modal-body, .modal-content"
      );

      if (
        scrollContainer &&
        scrollContainer.instanceOf(HTMLElement) &&
        target.instanceOf(HTMLElement)
      ) {
        const containerRect = scrollContainer.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const visibleTop = snapshot.vvOffsetTop;
        const visibleBottom = snapshot.measured
          ? snapshot.vvOffsetTop + snapshot.visibleHeight
          : containerRect.bottom;

        const nextTop = computeScrollTargetTop({
          scrollTop: scrollContainer.scrollTop,
          containerTop: containerRect.top,
          containerBottom: containerRect.bottom,
          visibleTop,
          visibleBottom,
          targetTop: targetRect.top,
          targetBottom: targetRect.bottom,
          margin: 16
        });

        if (nextTop !== null) {
          const reduceMotion =
            window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
          scrollContainer.scrollTo({
            top: nextTop,
            behavior: reduceMotion ? "auto" : "smooth"
          });
        }
      } else if (target.instanceOf(HTMLElement)) {
        target.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
  });

  input.addEventListener("blur", () => {
    cancelPending?.();
    cancelPending = null;
  });
}

/**
 * Attaches live `k`/`K` shorthand auto-conversion to a numeric text input
 * (e.g. typing `5k` immediately converts the field value to `5000`) and
 * keeps the field visible when a mobile keyboard opens.
 */
export function attachMoneyShorthand(
  input: HTMLInputElement,
  currencySymbol: string,
  onChange?: () => void
): void {
  attachKeyboardSafeFocus(input);
  input.addEventListener("input", () => {
    const expanded = expandMoneyShorthand(input.value, currencySymbol);
    if (expanded !== null) {
      input.value = expanded;
    }
    onChange?.();
  });
}
