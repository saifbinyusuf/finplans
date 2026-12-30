import { type App, Modal, Notice } from "obsidian";
import { formatLocalDateTime } from "../logic/budget";
import { findCategoryByNote, resolveExpenseCategory } from "../logic/categories";
import { formatInputAmount, formatMoney, parseMoneyInput } from "../logic/money";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type ExpenseCategoryDef,
  type ExpenseEntry,
  type MinorUnits,
  type MoneyFormatOptions,
  OTHERS_CATEGORY_ID,
  type Pocket,
  type PocketSummary,
  type TimeFormat
} from "../types";
import {
  attachKeyboardAwareLayout,
  createPinnedModalFooter,
  nextModalFormId,
  setModalHeaderSubtitle
} from "./keyboardLayout";
import {
  attachKeyboardSafeFocus,
  attachMoneyMathInput,
  formatExpressionPrefix
} from "./moneyInput";

export interface ExpenseEditUpdates {
  pocket: Pocket;
  amount: MinorUnits;
  note: string;
  category: ExpenseCategory;
}

/**
 * Focused modal for editing an existing expense's pocket, amount, category, and note
 * while preserving its original file path and `createdAt` timestamp.
 */
export class ExpenseEditModal extends Modal {
  private isSubmitting = false;
  private selectedPocketId: string;
  private draftCategory: ExpenseCategory;
  private categoryManuallyPicked: boolean;
  private draftNote: string;
  private stopKeyboardWatch: (() => void) | null = null;

  constructor(
    app: App,
    private readonly expense: ExpenseEntry,
    private readonly pockets: PocketSummary[],
    private readonly moneyFormat: MoneyFormatOptions,
    private readonly timeFormat: TimeFormat,
    private readonly categories: ReadonlyArray<ExpenseCategoryDef> = DEFAULT_EXPENSE_CATEGORIES,
    private readonly onSave: (updates: ExpenseEditUpdates) => Promise<void>
  ) {
    super(app);
    this.selectedPocketId = pockets.some((p) => p.pocket.id === expense.pocketId)
      ? expense.pocketId
      : (pockets[0]?.pocket.id ?? expense.pocketId);
    const resolved = resolveExpenseCategory(expense, categories);
    this.draftCategory = resolved.id;
    const explicit = expense.category?.trim();
    this.categoryManuallyPicked = Boolean(
      explicit &&
      explicit.toLowerCase() !== OTHERS_CATEGORY_ID &&
      categories.some(
        (cat) =>
          cat.id.toLowerCase() === explicit.toLowerCase() ||
          cat.label.toLowerCase() === explicit.toLowerCase()
      )
    );
    this.draftNote = expense.note;
  }

  onOpen(): void {
    this.setTitle("Edit expense");
    this.containerEl.addClass("finplans-modal-container");
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = attachKeyboardAwareLayout(this.containerEl);
    this.modalEl.addClass("finplans-modal", "finplans-modal-pinned");
    this.renderForm();
  }

  onClose(): void {
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = null;
    this.contentEl.empty();
  }

  private renderForm(): void {
    const { contentEl } = this;
    contentEl.empty();

    const sym = this.moneyFormat.currencySymbol;
    const bodyEl = contentEl.createDiv({ cls: "finplans-modal-body" });

    const originalPocketName =
      this.pockets.find((p) => p.pocket.id === this.expense.pocketId)?.pocket.name ?? "Pocket";
    setModalHeaderSubtitle(this.titleEl, {
      primaryText: originalPocketName,
      secondaryText: this.expense.createdAt
        ? formatLocalDateTime(this.expense.createdAt, this.timeFormat)
        : undefined
    });
    const metaRow = bodyEl.createDiv({ cls: "finplans-modal-meta" });
    const metaInfo = metaRow.createDiv({ cls: "finplans-modal-meta-info" });
    metaInfo.createSpan({
      cls: "finplans-modal-badge",
      text: originalPocketName
    });
    if (this.expense.createdAt) {
      metaInfo.createSpan({
        cls: "finplans-modal-submeta",
        text: `Recorded: ${formatLocalDateTime(this.expense.createdAt, this.timeFormat)}`
      });
    }

    const formId = nextModalFormId("finplans-edit-expense-form");
    const form = bodyEl.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    if (this.pockets.length > 1) {
      const pocketField = form.createDiv({ cls: "finplans-field" });
      pocketField.createEl("label", {
        cls: "finplans-label",
        text: "Pocket",
        attr: { for: "finplans-edit-expense-pocket" }
      });
      const pocketSelect = pocketField.createEl("select", {
        cls: "finplans-select",
        attr: { id: "finplans-edit-expense-pocket" }
      });
      for (const item of this.pockets) {
        const opt = pocketSelect.createEl("option", {
          text: item.pocket.name,
          attr: { value: item.pocket.id }
        });
        if (item.pocket.id === this.selectedPocketId) {
          opt.selected = true;
        }
      }
      pocketSelect.addEventListener("change", () => {
        this.selectedPocketId = pocketSelect.value;
        updateAfterHint();
      });
    }

    const amountField = form.createDiv({ cls: "finplans-field" });
    amountField.createEl("label", {
      cls: "finplans-label",
      text: `Amount (${sym})`,
      attr: { for: "finplans-edit-expense-amount" }
    });
    const amountInput = amountField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-edit-expense-amount",
        type: "text",
        inputmode: "decimal",
        enterkeyhint: "next",
        placeholder: "0"
      }
    });
    amountInput.value = formatInputAmount(this.expense.amount);

    const afterHint = amountField.createDiv({
      cls: "finplans-hint",
      attr: { "aria-live": "polite" }
    });
    const updateAfterHint = (): void => {
      const parsed = parseMoneyInput(amountInput.value, {
        allowZero: false,
        currencySymbol: sym
      });
      afterHint.removeClass("is-negative");
      if (parsed === null) {
        afterHint.setText("");
        return;
      }
      const targetSummary = this.pockets.find((p) => p.pocket.id === this.selectedPocketId);
      if (!targetSummary) {
        afterHint.setText(formatExpressionPrefix(amountInput.value, parsed, this.moneyFormat).replace(/ · $/, ""));
        return;
      }
      const nextRemaining = targetSummary.pocket.id === this.expense.pocketId
        ? targetSummary.remaining + this.expense.amount - parsed
        : targetSummary.remaining - parsed;
      const prefix = formatExpressionPrefix(amountInput.value, parsed, this.moneyFormat);
      if (nextRemaining < 0) {
        afterHint.addClass("is-negative");
        afterHint.setText(
          `${prefix}${targetSummary.pocket.name} over by ${formatMoney(-nextRemaining, this.moneyFormat)}`
        );
      } else {
        afterHint.setText(
          `${prefix}${targetSummary.pocket.name} remaining: ${formatMoney(nextRemaining, this.moneyFormat)}`
        );
      }
    };
    attachMoneyMathInput(amountInput, {
      currencySymbol: sym,
      moneyFormat: this.moneyFormat,
      allowZero: false,
      onChange: updateAfterHint
    });
    updateAfterHint();

    const categoryField = form.createDiv({ cls: "finplans-field" });
    categoryField.createSpan({
      cls: "finplans-label",
      text: "Category",
      attr: { id: "finplans-edit-expense-category-label" }
    });
    const pillsGroup = categoryField.createDiv({
      cls: "finplans-category-pills",
      attr: {
        role: "group",
        "aria-labelledby": "finplans-edit-expense-category-label"
      }
    });
    const pillButtons: Array<{ id: ExpenseCategory; el: HTMLButtonElement }> = [];
    const categoryHint = categoryField.createDiv({
      cls: "finplans-hint",
      attr: { "aria-live": "polite" }
    });
    const syncCategoryHint = (): void => {
      const matched = findCategoryByNote(this.draftNote, this.categories);
      if (this.draftCategory === OTHERS_CATEGORY_ID && matched && matched.id !== OTHERS_CATEGORY_ID) {
        categoryHint.setText(
          `Note matches "${matched.label}" — this expense will count under ${matched.label}.`
        );
      } else {
        categoryHint.setText("");
      }
    };
    const scrollActivePillIntoView = (smooth: boolean): void => {
      if (!pillsGroup.isConnected || pillsGroup.scrollWidth <= pillsGroup.clientWidth) {
        return;
      }
      const active = pillButtons.find((pill) => pill.id === this.draftCategory);
      if (!active) {
        return;
      }
      const pillEl = active.el;
      const left = pillEl.offsetLeft;
      const right = left + pillEl.offsetWidth;
      const viewLeft = pillsGroup.scrollLeft;
      const viewRight = viewLeft + pillsGroup.clientWidth;
      const pad = 12;
      const maxScrollLeft = pillsGroup.scrollWidth - pillsGroup.clientWidth;
      let nextScrollLeft: number | null = null;
      if (left < viewLeft + pad) {
        nextScrollLeft = Math.max(0, left - pad);
      } else if (right > viewRight - pad) {
        nextScrollLeft = Math.min(maxScrollLeft, right - pillsGroup.clientWidth + pad);
      }
      if (nextScrollLeft !== null && Math.abs(nextScrollLeft - viewLeft) >= 1) {
        const reduceMotion =
          pillsGroup.win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        pillsGroup.scrollTo({
          left: nextScrollLeft,
          behavior: smooth && !reduceMotion ? "smooth" : "auto"
        });
      }
    };
    const syncCategoryPills = (scrollToActive = false): void => {
      for (const pill of pillButtons) {
        const active = pill.id === this.draftCategory;
        pill.el.toggleClass("is-active", active);
        pill.el.setAttr("aria-pressed", active ? "true" : "false");
      }
      syncCategoryHint();
      if (scrollToActive) {
        scrollActivePillIntoView(true);
      }
    };
    for (const cat of this.categories) {
      const btn = pillsGroup.createEl("button", {
        cls: "finplans-category-pill",
        text: cat.label,
        attr: {
          type: "button",
          "aria-pressed": cat.id === this.draftCategory ? "true" : "false"
        }
      });
      if (cat.id === this.draftCategory) {
        btn.addClass("is-active");
      }
      btn.addEventListener("click", () => {
        this.categoryManuallyPicked = true;
        if (this.draftCategory !== cat.id) {
          this.draftCategory = cat.id;
          syncCategoryPills(true);
        } else {
          syncCategoryHint();
        }
      });
      pillButtons.push({ id: cat.id, el: btn });
    }
    syncCategoryHint();
    pillsGroup.win.requestAnimationFrame(() => {
      scrollActivePillIntoView(false);
    });

    const noteField = form.createDiv({ cls: "finplans-field" });
    noteField.createEl("label", {
      cls: "finplans-label",
      text: "Note (optional)",
      attr: { for: "finplans-edit-expense-note" }
    });
    const noteInput = noteField.createEl("input", {
      cls: "finplans-input",
      attr: {
        id: "finplans-edit-expense-note",
        type: "text",
        enterkeyhint: "done",
        placeholder: "Coffee, groceries, transport..."
      }
    });
    noteInput.value = this.draftNote;
    noteInput.addEventListener("input", () => {
      this.draftNote = noteInput.value;
      if (!this.categoryManuallyPicked) {
        const matched = findCategoryByNote(noteInput.value, this.categories);
        if (matched && matched.id !== this.draftCategory) {
          this.draftCategory = matched.id;
          syncCategoryPills(true);
          return;
        }
      }
      syncCategoryHint();
    });
    attachKeyboardSafeFocus(noteInput, noteField);

    const { errorEl, submitBtn } = createPinnedModalFooter(
      contentEl,
      formId,
      "Save changes"
    );

    form.addEventListener("submit", (evt) => {
      evt.preventDefault();
      if (this.isSubmitting) {
        return;
      }

      const targetPocket = this.pockets.find((p) => p.pocket.id === this.selectedPocketId)?.pocket;
      if (!targetPocket) {
        errorEl.setText("Select a valid pocket.");
        return;
      }

      const parsed = parseMoneyInput(amountInput.value, {
        allowZero: false,
        currencySymbol: sym
      });
      if (parsed === null) {
        errorEl.setText("Enter a valid amount greater than 0.");
        amountInput.focus();
        return;
      }

      this.isSubmitting = true;
      submitBtn.disabled = true;
      errorEl.setText("");

      void (async () => {
        try {
          await this.onSave({
            pocket: targetPocket,
            amount: parsed,
            note: noteInput.value.trim(),
            category: this.draftCategory
          });
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to update expense.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    window.setTimeout(() => {
      amountInput.focus();
      amountInput.select();
    }, 0);
  }
}
