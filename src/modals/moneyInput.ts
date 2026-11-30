import { expandMoneyShorthand } from "../logic/money";

/**
 * Attaches live `k`/`K` shorthand auto-conversion to a numeric text input
 * (e.g. typing `5k` immediately converts the field value to `5000`).
 */
export function attachMoneyShorthand(
  input: HTMLInputElement,
  currencySymbol: string,
  onChange?: () => void
): void {
  input.addEventListener("input", () => {
    const expanded = expandMoneyShorthand(input.value, currencySymbol);
    if (expanded !== null) {
      input.value = expanded;
    }
    onChange?.();
  });
}
