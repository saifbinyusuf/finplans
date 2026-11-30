import { expandMoneyShorthand } from "../logic/money";

/**
 * Scrolls an input's containing field smoothly into the visible viewport after
 * the mobile on-screen keyboard finishes animating up.
 */
export function attachKeyboardSafeFocus(
  input: HTMLElement,
  scrollTarget?: HTMLElement
): void {
  input.addEventListener("focus", () => {
    const target = scrollTarget ?? input.closest(".finplans-field") ?? input;
    window.setTimeout(() => {
      if (target && target.instanceOf(HTMLElement)) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 250);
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
