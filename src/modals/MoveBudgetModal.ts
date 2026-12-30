import { type App, Modal, Notice } from "obsidian";
import { formatInputAmount, formatMoney, parseMoneyInput } from "../logic/money";
import type { MinorUnits, MoneyFormatOptions, PocketSummary } from "../types";
import {
  attachKeyboardAwareLayout,
  createPinnedModalFooter,
  nextModalFormId,
  setModalHeaderSubtitle
} from "./keyboardLayout";
import { attachMoneyMathInput, formatExpressionPrefix } from "./moneyInput";

type MoveDirection = "out" | "in";

/**
 * Reallocates budget between two pockets in a single step without changing
 * total allocated budget or Unallocated.
 */
export class MoveBudgetModal extends Modal {
  private direction: MoveDirection;
  private draftOtherPocketId: string;
  private draftAmount = "";
  private isSubmitting = false;
  private stopKeyboardWatch: (() => void) | null = null;

  constructor(
    app: App,
    private readonly currentSummary: PocketSummary,
    private readonly allSummaries: PocketSummary[],
    private readonly moneyFormat: MoneyFormatOptions,
    private readonly onMove: (
      fromPocketId: string,
      toPocketId: string,
      amount: MinorUnits
    ) => Promise<void>
  ) {
    super(app);
    const others = this.getOtherPockets();
    this.direction = currentSummary.remaining < 0 ? "in" : "out";
    if (this.direction === "in") {
      const positive = others.find((p) => p.remaining > 0);
      this.draftOtherPocketId = positive?.pocket.id ?? others[0]?.pocket.id ?? "";
    } else {
      this.draftOtherPocketId = others[0]?.pocket.id ?? "";
    }
  }

  private getOtherPockets(): PocketSummary[] {
    return this.allSummaries.filter((p) => p.pocket.id !== this.currentSummary.pocket.id);
  }

  onOpen(): void {
    this.setTitle("Move budget");
    setModalHeaderSubtitle(this.titleEl, {
      primaryText: `${this.currentSummary.pocket.name}: ${formatMoney(this.currentSummary.remaining, this.moneyFormat)}`,
      primaryNegative: this.currentSummary.remaining < 0,
      secondaryText: `Budget: ${formatMoney(this.currentSummary.pocket.amount, this.moneyFormat)}`
    });
    this.containerEl.addClass("finplans-modal-container");
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = attachKeyboardAwareLayout(this.containerEl);
    this.modalEl.addClass("finplans-modal", "finplans-modal-pinned");
    this.renderBody();
  }

  onClose(): void {
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = null;
    this.contentEl.empty();
  }

  private renderBody(): void {
    const { contentEl } = this;
    contentEl.empty();

    const sym = this.moneyFormat.currencySymbol;
    const bodyEl = contentEl.createDiv({ cls: "finplans-modal-body" });

    const metaRow = bodyEl.createDiv({ cls: "finplans-modal-meta" });
    const metaInfo = metaRow.createDiv({ cls: "finplans-modal-meta-info" });
    metaInfo.createSpan({
      cls: this.currentSummary.remaining < 0
        ? "finplans-modal-badge is-negative"
        : "finplans-modal-badge",
      text: `${this.currentSummary.pocket.name}: ${formatMoney(this.currentSummary.remaining, this.moneyFormat)}`
    });
    metaInfo.createSpan({
      cls: "finplans-modal-submeta",
      text: `Budget: ${formatMoney(this.currentSummary.pocket.amount, this.moneyFormat)}`
    });

    const others = this.getOtherPockets();
    if (others.length === 0) {
      bodyEl.createDiv({
        cls: "finplans-empty-state",
        text: "Add another pocket first to move budget between pockets."
      });
      return;
    }

    const segmented = bodyEl.createDiv({ cls: "finplans-segmented" });
    const moveOutBtn = segmented.createEl("button", {
      cls: this.direction === "out"
        ? "finplans-segmented-btn is-active"
        : "finplans-segmented-btn",
      text: "Move out",
      attr: { type: "button" }
    });
    const moveInBtn = segmented.createEl("button", {
      cls: this.direction === "in"
        ? "finplans-segmented-btn is-active"
        : "finplans-segmented-btn",
      text: "Move in",
      attr: { type: "button" }
    });

    moveOutBtn.addEventListener("click", () => {
      if (this.direction !== "out") {
        this.direction = "out";
        this.renderBody();
      }
    });
    moveInBtn.addEventListener("click", () => {
      if (this.direction !== "in") {
        this.direction = "in";
        this.renderBody();
      }
    });

    const selectedOther =
      others.find((p) => p.pocket.id === this.draftOtherPocketId) ?? others[0];
    if (!selectedOther) {
      return;
    }
    this.draftOtherPocketId = selectedOther.pocket.id;

    const getSource = (): PocketSummary =>
      this.direction === "out" ? this.currentSummary : selectedOther;
    const getDestination = (): PocketSummary =>
      this.direction === "out" ? selectedOther : this.currentSummary;

    const formId = nextModalFormId("finplans-move-budget-form");
    const form = bodyEl.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    const pocketField = form.createDiv({ cls: "finplans-field" });
    pocketField.createEl("label", {
      cls: "finplans-label",
      text: this.direction === "out" ? "To pocket" : "From pocket",
      attr: { for: "finplans-move-budget-pocket" }
    });
    const pocketSelect = pocketField.createEl("select", {
      cls: "finplans-select",
      attr: { id: "finplans-move-budget-pocket" }
    });
    for (const item of others) {
      const remLabel = item.remaining < 0
        ? `${formatMoney(-item.remaining, this.moneyFormat)} over`
        : `${formatMoney(item.remaining, this.moneyFormat)} left`;
      const opt = pocketSelect.createEl("option", {
        text: `${item.pocket.name} (${remLabel})`,
        attr: { value: item.pocket.id }
      });
      if (item.pocket.id === selectedOther.pocket.id) {
        opt.selected = true;
      }
    }
    pocketSelect.addEventListener("change", () => {
      this.draftOtherPocketId = pocketSelect.value;
      this.renderBody();
    });

    const source = getSource();
    const destination = getDestination();
    const noSourceBudget = source.pocket.amount <= 0;

    if (noSourceBudget) {
      form.createDiv({
        cls: "finplans-hint",
        text: `"${source.pocket.name}" has no budget to move.`
      });
    }

    const amountField = form.createDiv({ cls: "finplans-field" });
    const amountHeader = amountField.createDiv({ cls: "finplans-field-header-row" });
    amountHeader.createEl("label", {
      cls: "finplans-label",
      text: `Amount (${sym})`,
      attr: { for: "finplans-move-budget-amount" }
    });

    let quickFillAmount: MinorUnits | null = null;
    let quickFillText = "";
    if (this.direction === "out" && this.currentSummary.remaining > 0) {
      quickFillAmount = this.currentSummary.remaining;
      quickFillText = `Use remaining (${formatMoney(quickFillAmount, this.moneyFormat)})`;
    } else if (this.direction === "in") {
      if (this.currentSummary.remaining < 0 && source.pocket.amount > 0) {
        quickFillAmount = Math.min(-this.currentSummary.remaining, source.pocket.amount);
        quickFillText = `Cover overspend (${formatMoney(quickFillAmount, this.moneyFormat)})`;
      } else if (source.remaining > 0) {
        quickFillAmount = source.remaining;
        quickFillText = `Use remaining (${formatMoney(quickFillAmount, this.moneyFormat)})`;
      }
    }

    let quickFillBtn: HTMLButtonElement | null = null;
    if (quickFillAmount !== null && quickFillAmount > 0) {
      quickFillBtn = amountHeader.createEl("button", {
        cls: "finplans-quick-fill-btn",
        text: quickFillText,
        attr: { type: "button" }
      });
    }

    const amountInput = amountField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-move-budget-amount",
        type: "text",
        inputmode: "decimal",
        enterkeyhint: "done",
        placeholder: "0"
      }
    });
    amountInput.value = this.draftAmount;

    const afterHint = amountField.createDiv({
      cls: "finplans-hint",
      attr: { "aria-live": "polite" }
    });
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
      const prefix = formatExpressionPrefix(amountInput.value, parsed, this.moneyFormat);
      if (parsed > source.pocket.amount) {
        afterHint.addClass("is-negative");
        afterHint.setText(`${prefix}Exceeds "${source.pocket.name}" budget`);
        return;
      }
      const fromNext = source.remaining - parsed;
      const toNext = destination.remaining + parsed;
      if (fromNext < 0) {
        afterHint.addClass("is-negative");
        afterHint.setText(
          `${prefix}${source.pocket.name} will be over by ${formatMoney(-fromNext, this.moneyFormat)}`
        );
        return;
      }
      const toText = toNext < 0
        ? `${formatMoney(-toNext, this.moneyFormat)} over`
        : `${formatMoney(toNext, this.moneyFormat)} left`;
      afterHint.setText(
        `${prefix}${source.pocket.name}: ${formatMoney(fromNext, this.moneyFormat)} left · ${destination.pocket.name}: ${toText}`
      );
    };
    attachMoneyMathInput(amountInput, {
      currencySymbol: sym,
      moneyFormat: this.moneyFormat,
      allowZero: false,
      onChange: updateAfterHint
    });
    updateAfterHint();

    const { errorEl, submitBtn } = createPinnedModalFooter(
      contentEl,
      formId,
      "Move budget"
    );
    submitBtn.disabled = noSourceBudget;

    if (quickFillBtn && quickFillAmount !== null) {
      const fillVal = quickFillAmount;
      quickFillBtn.addEventListener("click", () => {
        amountInput.value = formatInputAmount(fillVal);
        updateAfterHint();
        errorEl.setText("");
        if (!submitBtn.disabled) {
          submitBtn.focus();
        }
      });
    }

    form.addEventListener("submit", (evt) => {
      evt.preventDefault();
      if (this.isSubmitting || noSourceBudget) {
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
      if (parsed > source.pocket.amount) {
        errorEl.setText(`Amount exceeds "${source.pocket.name}" budget.`);
        amountInput.focus();
        return;
      }

      this.isSubmitting = true;
      submitBtn.disabled = true;
      errorEl.setText("");

      void (async () => {
        try {
          await this.onMove(source.pocket.id, destination.pocket.id, parsed);
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to move budget.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    if (!noSourceBudget) {
      window.setTimeout(() => {
        amountInput.focus();
      }, 0);
    }
  }
}
