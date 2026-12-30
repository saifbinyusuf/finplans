import {
  attachKeyboardAwareLayout,
  attachModalHeaderMoreButton,
  createPinnedModalFooter,
  nextModalFormId,
  setModalHeaderSubtitle
} from "./keyboardLayout";
import { type App, Modal, Notice, setIcon } from "obsidian";
import { findCategoryByNote, getDefaultPocketCategory } from "../logic/categories";
import { formatInputAmount, formatMoney, parseMoneyInput } from "../logic/money";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type ExpenseCategoryDef,
  type MinorUnits,
  type MoneyFormatOptions,
  OTHERS_CATEGORY_ID,
  type PocketSummary
} from "../types";
import {
  attachKeyboardSafeFocus,
  attachMoneyMathInput,
  formatExpressionPrefix
} from "./moneyInput";

type PocketActionTab = "expense" | "size";

export interface PocketActionCallbacks {
  onAddExpense: (
    amount: MinorUnits,
    note: string,
    category: ExpenseCategory
  ) => Promise<void>;
  onChangeSize: (newAmount: MinorUnits) => Promise<void>;
  onOpenOptions?: (evt: MouseEvent, closeModal: () => void) => void;
}

/**
 * Segmented 2-option modal opened on pocket card tap.
 * Defaults to "Add expense" with auto-focused numeric input, with a 1-tap switch
 * to "Change pocket size".
 */
export class PocketActionModal extends Modal {
  private activeTab: PocketActionTab = "expense";
  private isSubmitting = false;
  private draftAmount = "";
  private readonly defaultCategory: ExpenseCategory;
  private draftCategory: ExpenseCategory;
  private categoryManuallyPicked = false;
  private draftNote = "";
  private draftSize: string | null = null;
  private stopKeyboardWatch: (() => void) | null = null;
  private headerMoreBtn: HTMLButtonElement | null = null;

  constructor(
    app: App,
    private readonly summary: PocketSummary,
    private readonly moneyFormat: MoneyFormatOptions,
    private readonly callbacks: PocketActionCallbacks,
    private readonly categories: ReadonlyArray<ExpenseCategoryDef> = DEFAULT_EXPENSE_CATEGORIES
  ) {
    super(app);
    this.defaultCategory = getDefaultPocketCategory(
      summary.pocket.name,
      summary.expenses,
      categories
    );
    this.draftCategory = this.defaultCategory;
  }

  onOpen(): void {
    this.setTitle(this.summary.pocket.name);
    setModalHeaderSubtitle(this.titleEl, {
      primaryText: `Remaining: ${formatMoney(this.summary.remaining, this.moneyFormat)}`,
      primaryNegative: this.summary.remaining < 0,
      secondaryText: `Budget: ${formatMoney(this.summary.pocket.amount, this.moneyFormat)}`
    });
    this.containerEl.addClass("finplans-modal-container");
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = attachKeyboardAwareLayout(this.containerEl);
    this.modalEl.addClass("finplans-modal", "finplans-modal-pinned");
    if (this.callbacks.onOpenOptions) {
      const onOpenOptions = this.callbacks.onOpenOptions;
      this.headerMoreBtn = attachModalHeaderMoreButton(this.modalEl, {
        ariaLabel: `Options for ${this.summary.pocket.name}`,
        onClick: (evt) => {
          onOpenOptions(evt, () => this.close());
        }
      });
    }
    this.renderBody();
  }

  onClose(): void {
    this.headerMoreBtn?.remove();
    this.headerMoreBtn = null;
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = null;
    this.contentEl.empty();
  }

  private renderBody(): void {
    const { contentEl } = this;
    contentEl.empty();

    const bodyEl = contentEl.createDiv({ cls: "finplans-modal-body" });

    const metaRow = bodyEl.createDiv({ cls: "finplans-modal-meta" });
    const metaInfo = metaRow.createDiv({ cls: "finplans-modal-meta-info" });
    const remainingText = formatMoney(this.summary.remaining, this.moneyFormat);
    const remainingLabel = metaInfo.createSpan({
      cls: this.summary.remaining < 0
        ? "finplans-modal-badge is-negative"
        : "finplans-modal-badge",
      text: `Remaining: ${remainingText}`
    });
    remainingLabel.setAttr("aria-live", "polite");

    metaInfo.createSpan({
      cls: "finplans-modal-submeta",
      text: `Budget: ${formatMoney(this.summary.pocket.amount, this.moneyFormat)}`
    });

    if (this.callbacks.onOpenOptions) {
      const onOpenOptions = this.callbacks.onOpenOptions;
      const moreBtn = metaRow.createEl("button", {
        cls: "finplans-icon-btn finplans-modal-more-btn",
        attr: {
          type: "button",
          "aria-label": `Options for ${this.summary.pocket.name}`
        }
      });
      setIcon(moreBtn, "more-vertical");
      moreBtn.addEventListener("click", (evt) => {
        onOpenOptions(evt, () => this.close());
      });
    }

    const segmented = bodyEl.createDiv({ cls: "finplans-segmented" });
    const expenseTabBtn = segmented.createEl("button", {
      cls: this.activeTab === "expense"
        ? "finplans-segmented-btn is-active"
        : "finplans-segmented-btn",
      text: "Add expense",
      attr: { type: "button" }
    });
    const sizeTabBtn = segmented.createEl("button", {
      cls: this.activeTab === "size"
        ? "finplans-segmented-btn is-active"
        : "finplans-segmented-btn",
      text: "Change pocket size",
      attr: { type: "button" }
    });

    expenseTabBtn.addEventListener("click", () => {
      if (this.activeTab !== "expense") {
        this.activeTab = "expense";
        this.renderBody();
      }
    });

    sizeTabBtn.addEventListener("click", () => {
      if (this.activeTab !== "size") {
        this.activeTab = "size";
        this.renderBody();
      }
    });

    if (this.activeTab === "expense") {
      this.renderAddExpenseForm(bodyEl, contentEl);
    } else {
      this.renderChangeSizeForm(bodyEl, contentEl);
    }
  }

  private renderAddExpenseForm(container: HTMLElement, modalContentEl: HTMLElement): void {
    const sym = this.moneyFormat.currencySymbol;
    const formId = nextModalFormId("finplans-expense-form");
    const form = container.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    const amountField = form.createDiv({ cls: "finplans-field" });
    const amountHeader = amountField.createDiv({ cls: "finplans-field-header-row" });
    amountHeader.createEl("label", {
      cls: "finplans-label",
      text: `Amount (${sym})`,
      attr: { for: "finplans-expense-amount" }
    });
    let quickFillBtn: HTMLButtonElement | null = null;
    if (this.summary.remaining > 0) {
      quickFillBtn = amountHeader.createEl("button", {
        cls: "finplans-quick-fill-btn",
        text: `Use remaining (${formatMoney(this.summary.remaining, this.moneyFormat)})`,
        attr: { type: "button" }
      });
    }

    const amountInput = amountField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-expense-amount",
        type: "text",
        inputmode: "decimal",
        enterkeyhint: "next",
        placeholder: "0"
      }
    });
    amountInput.value = this.draftAmount;

    const afterHint = amountField.createDiv({ cls: "finplans-hint", attr: { "aria-live": "polite" } });
    const updateAfterHint = (): void => {
      this.draftAmount = amountInput.value;
      const parsed = parseMoneyInput(amountInput.value, {
        allowZero: false,
        currencySymbol: sym
      });
      afterHint.removeClass("is-negative");
      if (parsed === null) {
        afterHint.setText("");
        return;
      }
      const next = this.summary.remaining - parsed;
      const prefix = formatExpressionPrefix(amountInput.value, parsed, this.moneyFormat);
      if (next < 0) {
        afterHint.addClass("is-negative");
        afterHint.setText(`${prefix}Over budget by ${formatMoney(-next, this.moneyFormat)}`);
      } else {
        afterHint.setText(`${prefix}Remaining after: ${formatMoney(next, this.moneyFormat)}`);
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
      attr: { id: "finplans-expense-category-label" }
    });
    const pillsGroup = categoryField.createDiv({
      cls: "finplans-category-pills",
      attr: {
        role: "group",
        "aria-labelledby": "finplans-expense-category-label"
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
      attr: { for: "finplans-expense-note" }
    });
    const noteInput = noteField.createEl("input", {
      cls: "finplans-input",
      attr: {
        id: "finplans-expense-note",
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
        const nextCategory = matched ? matched.id : this.defaultCategory;
        if (nextCategory !== this.draftCategory) {
          this.draftCategory = nextCategory;
          syncCategoryPills(true);
          return;
        }
      }
      syncCategoryHint();
    });
    attachKeyboardSafeFocus(noteInput, noteField);

    const { errorEl, submitBtn } = createPinnedModalFooter(
      modalContentEl,
      formId,
      "Add expense"
    );

    if (quickFillBtn) {
      quickFillBtn.addEventListener("click", () => {
        amountInput.value = formatInputAmount(this.summary.remaining);
        updateAfterHint();
        errorEl.setText("");
        submitBtn.focus();
      });
    }

    form.addEventListener("submit", (evt) => {
      evt.preventDefault();
      if (this.isSubmitting) {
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
          await this.callbacks.onAddExpense(
            parsed,
            noteInput.value.trim(),
            this.draftCategory
          );
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to save expense.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    window.setTimeout(() => {
      amountInput.focus();
    }, 0);
  }

  private renderChangeSizeForm(container: HTMLElement, modalContentEl: HTMLElement): void {
    const sym = this.moneyFormat.currencySymbol;
    const formId = nextModalFormId("finplans-pocket-size-form");
    const form = container.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    const sizeField = form.createDiv({ cls: "finplans-field" });
    sizeField.createEl("label", {
      cls: "finplans-label",
      text: `Pocket size (${sym})`,
      attr: { for: "finplans-pocket-size" }
    });
    const sizeInput = sizeField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-pocket-size",
        type: "text",
        inputmode: "decimal",
        enterkeyhint: "done",
        placeholder: "0"
      }
    });
    sizeInput.value = this.draftSize ?? formatInputAmount(this.summary.pocket.amount);

    const previewEl = form.createDiv({ cls: "finplans-hint" });
    const updatePreview = (): void => {
      this.draftSize = sizeInput.value;
      const parsed = parseMoneyInput(sizeInput.value, {
        allowZero: true,
        currencySymbol: sym
      });
      if (parsed === null) {
        previewEl.setText("Enter 0 or a positive amount.");
        return;
      }
      const nextRemaining = parsed - this.summary.spent;
      const prefix = formatExpressionPrefix(sizeInput.value, parsed, this.moneyFormat);
      previewEl.setText(
        `${prefix}New remaining after ${formatMoney(this.summary.spent, this.moneyFormat)} spent: ${formatMoney(nextRemaining, this.moneyFormat)}`
      );
    };
    updatePreview();
    attachMoneyMathInput(sizeInput, {
      currencySymbol: sym,
      moneyFormat: this.moneyFormat,
      allowZero: true,
      onChange: updatePreview
    });

    const { errorEl, submitBtn } = createPinnedModalFooter(
      modalContentEl,
      formId,
      "Save size"
    );

    form.addEventListener("submit", (evt) => {
      evt.preventDefault();
      if (this.isSubmitting) {
        return;
      }

      const parsed = parseMoneyInput(sizeInput.value, {
        allowZero: true,
        currencySymbol: sym
      });
      if (parsed === null) {
        errorEl.setText("Enter a valid non-negative amount.");
        sizeInput.focus();
        return;
      }

      this.isSubmitting = true;
      submitBtn.disabled = true;
      errorEl.setText("");

      void (async () => {
        try {
          await this.callbacks.onChangeSize(parsed);
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to update pocket size.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    window.setTimeout(() => {
      sizeInput.focus();
      sizeInput.select();
    }, 0);
  }
}
