import { isHTMLElement } from "../dom";
import { computeScrollTargetTop } from "../logic/keyboard";
import {
  evaluateMoneyEquals,
  expandMoneyShorthand,
  formatMoney,
  hasMoneyExpression,
  parseMoneyInput
} from "../logic/money";
import type { MinorUnits, MoneyFormatOptions } from "../types";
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

      if (isHTMLElement(scrollContainer) && isHTMLElement(target)) {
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
            input.win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
          scrollContainer.scrollTo({
            top: nextTop,
            behavior: reduceMotion ? "auto" : "smooth"
          });
        }
      } else if (isHTMLElement(target)) {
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
 * Formats a compact `= <amount> · ` prefix when `raw` is an inline math expression
 * that parses cleanly, or `""` otherwise.
 */
export function formatExpressionPrefix(
  raw: string,
  parsed: MinorUnits | null,
  moneyFormat: MoneyFormatOptions | string
): string {
  if (parsed === null || !hasMoneyExpression(raw)) {
    return "";
  }
  return `= ${formatMoney(parsed, moneyFormat)} · `;
}

export interface MoneyMathInputOptions {
  currencySymbol: string;
  moneyFormat?: MoneyFormatOptions;
  allowZero?: boolean;
  onChange?: () => void;
  showMathButtons?: boolean;
  showStandalonePreview?: boolean;
}

function insertMathOperator(input: HTMLInputElement, op: "+" | "-"): void {
  const val = input.value;
  if (!val.trim()) {
    return;
  }

  let start = input.selectionStart ?? val.length;
  let end = input.selectionEnd ?? val.length;

  // If the entire existing amount is selected (e.g. from auto-select on focus),
  // collapse caret to the end so "8000" becomes "8000+" instead of wiping it.
  if (start === 0 && end === val.length) {
    start = val.length;
    end = val.length;
  }

  const before = val.slice(0, start);
  const after = val.slice(end);
  const trimmedBefore = before.replace(/\s+$/, "");
  const lastChar = trimmedBefore.slice(-1);

  let nextBefore: string;
  if (lastChar === "+" || lastChar === "-" || lastChar === "\u2212") {
    nextBefore = `${trimmedBefore.slice(0, -1)}${op}`;
  } else {
    nextBefore = `${before}${op}`;
  }

  input.value = `${nextBefore}${after}`;
  const nextCaret = nextBefore.length;
  input.focus({ preventScroll: true });
  try {
    input.setSelectionRange(nextCaret, nextCaret);
  } catch {
    // Some input types do not support setSelectionRange.
  }
}

/**
 * Enhances a numeric text input with live `=` evaluation, `k`/`K` shorthand
 * expansion (including inside `+`/`-` expressions), focus-safe inline `+` / `−`
 * operator buttons (so mobile keeps `inputmode="decimal"`), an optional live
 * `= <amount>` preview hint, and mobile keyboard-safe scrolling.
 */
export function attachMoneyMathInput(
  input: HTMLInputElement,
  options: MoneyMathInputOptions
): void {
  const {
    currencySymbol,
    moneyFormat,
    allowZero = false,
    onChange,
    showMathButtons = true,
    showStandalonePreview = false
  } = options;

  let scrollTarget: HTMLElement | undefined;
  let anchorAfter: HTMLElement = input;

  if (showMathButtons && input.parentElement) {
    const parent = input.parentElement;
    const wrap = parent.createDiv({ cls: "finplans-money-input-wrap" });
    parent.insertBefore(wrap, input);
    wrap.appendChild(input);

    const ops = wrap.createDiv({
      cls: "finplans-money-ops",
      attr: { role: "group", "aria-label": "Math operators" }
    });
    const plusBtn = ops.createEl("button", {
      cls: "finplans-money-op-btn",
      text: "+",
      attr: {
        type: "button",
        tabindex: "-1",
        "aria-label": "Add amount"
      }
    });
    const minusBtn = ops.createEl("button", {
      cls: "finplans-money-op-btn",
      text: "\u2212",
      attr: {
        type: "button",
        tabindex: "-1",
        "aria-label": "Subtract amount"
      }
    });

    scrollTarget = wrap;
    anchorAfter = wrap;

    const bindOp = (btn: HTMLButtonElement, op: "+" | "-"): void => {
      btn.addEventListener("mousedown", (evt) => {
        evt.preventDefault();
      });
      btn.addEventListener("click", () => {
        insertMathOperator(input, op);
        handleInput();
      });
    };
    bindOp(plusBtn, "+");
    bindOp(minusBtn, "-");
  }

  let previewEl: HTMLElement | null = null;
  if (showStandalonePreview && anchorAfter.parentElement) {
    const parent = anchorAfter.parentElement;
    previewEl = parent.createDiv({
      cls: "finplans-hint finplans-math-preview",
      attr: { "aria-live": "polite" }
    });
    if (anchorAfter.nextSibling) {
      parent.insertBefore(previewEl, anchorAfter.nextSibling);
    }
  }

  const updatePreview = (): void => {
    if (!previewEl) {
      return;
    }
    const raw = input.value;
    previewEl.removeClass("is-negative");
    if (!hasMoneyExpression(raw)) {
      previewEl.setText("");
      return;
    }
    const parsed = parseMoneyInput(raw, { allowZero, currencySymbol });
    if (parsed !== null) {
      previewEl.setText(`= ${formatMoney(parsed, moneyFormat ?? currencySymbol)}`);
      return;
    }
    if (!allowZero) {
      const zeroOk = parseMoneyInput(raw, { allowZero: true, currencySymbol });
      if (zeroOk === 0) {
        previewEl.addClass("is-negative");
        previewEl.setText("Amount must be greater than 0");
        return;
      }
    }
    // Check if expression is syntactically complete but evaluates negative.
    const trimmed = raw.trim().replace(/\u2212/g, "-");
    if (!/[+-]$/.test(trimmed)) {
      const checkParts = trimmed.split(/([+-])/);
      if (checkParts.length >= 3 && checkParts.length % 2 === 1) {
        const lastPart = checkParts[checkParts.length - 1]?.trim() ?? "";
        if (lastPart && /\d/.test(lastPart)) {
          const allTermsValid = checkParts.every((part, idx) =>
            idx % 2 === 1 || parseMoneyInput(part, { allowZero: true, currencySymbol }) !== null
          );
          if (allTermsValid) {
            previewEl.addClass("is-negative");
            previewEl.setText("Total cannot be negative");
            return;
          }
        }
      }
    }
    previewEl.setText("");
  };

  const handleInput = (): void => {
    const evaluated = evaluateMoneyEquals(input.value, currencySymbol);
    if (evaluated !== null) {
      input.value = evaluated;
    } else {
      const expanded = expandMoneyShorthand(input.value, currencySymbol);
      if (expanded !== null) {
        input.value = expanded;
      }
    }
    updatePreview();
    onChange?.();
  };

  attachKeyboardSafeFocus(input, scrollTarget);
  input.addEventListener("input", handleInput);
  updatePreview();
}

/**
 * Attaches live `=` evaluation and `k`/`K` shorthand auto-conversion to a numeric
 * text input (e.g. typing `5k` -> `5000`, `250+180=` -> `430`) and keeps the field
 * visible when a mobile keyboard opens.
 */
export function attachMoneyShorthand(
  input: HTMLInputElement,
  currencySymbol: string,
  onChange?: () => void
): void {
  attachMoneyMathInput(input, {
    currencySymbol,
    onChange,
    showMathButtons: false,
    showStandalonePreview: false
  });
}
