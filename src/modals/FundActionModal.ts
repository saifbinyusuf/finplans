import {
  attachKeyboardAwareLayout,
  attachModalHeaderMoreButton,
  createPinnedModalFooter,
  nextModalFormId,
  setModalHeaderSubtitle
} from "./keyboardLayout";
import { type App, Modal, Notice, setIcon } from "obsidian";
import { formatMonthLabel } from "../logic/budget";
import { getDefaultFundTargetMonth } from "../logic/funds";
import { formatInputAmount, formatMoney, parseMoneyInput } from "../logic/money";
import type { Fund, FundSummary, MinorUnits, MoneyFormatOptions } from "../types";
import {
  attachKeyboardSafeFocus,
  attachMoneyMathInput,
  formatExpressionPrefix
} from "./moneyInput";

type FundActionTab = "move" | "deposit" | "withdraw";
type MoveTargetKind = "month" | "fund";

export interface FundActionCallbacks {
  onMoveToMonth: (month: string, amount: MinorUnits, note: string) => Promise<void>;
  onMoveToFund: (targetFund: Fund, amount: MinorUnits, note: string) => Promise<void>;
  onDeposit: (amount: MinorUnits, note: string) => Promise<void>;
  onWithdraw: (amount: MinorUnits, note: string) => Promise<void>;
  onOpenOptions?: (evt: MouseEvent, closeModal: () => void) => void;
}

/**
 * Segmented 3-option modal opened on Fund card tap:
 * - "Move" transfers money from this fund to a month (current by default) or another fund.
 * - "Deposit" adds money directly into this fund.
 * - "Withdraw" removes money directly from this fund (capped at balance).
 */
export class FundActionModal extends Modal {
  private stopKeyboardWatch: (() => void) | null = null;
  private headerMoreBtn: HTMLButtonElement | null = null;
  private activeTab: FundActionTab = "move";
  private moveTargetKind: MoveTargetKind = "month";
  private isSubmitting = false;
  private draftAmount = "";
  private draftNote = "";
  private draftMonth: string | null;
  private draftTargetFundId: string | null;

  constructor(
    app: App,
    private readonly summary: FundSummary,
    private readonly allFunds: FundSummary[],
    private readonly existingMonths: string[],
    private readonly currentMonth: string,
    private readonly moneyFormat: MoneyFormatOptions,
    private readonly callbacks: FundActionCallbacks
  ) {
    super(app);
    this.draftMonth = getDefaultFundTargetMonth(existingMonths, currentMonth);
    const otherFunds = allFunds.filter((f) => f.fund.id !== summary.fund.id);
    this.draftTargetFundId = otherFunds[0]?.fund.id ?? null;
  }

  onOpen(): void {
    this.setTitle(this.summary.fund.name);
    setModalHeaderSubtitle(this.titleEl, {
      primaryText: `Balance: ${formatMoney(this.summary.balance, this.moneyFormat)}`,
      secondaryText: this.summary.fund.target !== undefined && this.summary.fund.target > 0
        ? `Target: ${formatMoney(this.summary.fund.target, this.moneyFormat)}`
        : undefined
    });
    this.containerEl.addClass("finplans-modal-container");
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = attachKeyboardAwareLayout(this.containerEl);
    this.modalEl.addClass("finplans-modal", "finplans-modal-pinned");
    if (this.callbacks.onOpenOptions) {
      const onOpenOptions = this.callbacks.onOpenOptions;
      this.headerMoreBtn = attachModalHeaderMoreButton(this.modalEl, {
        ariaLabel: `Options for ${this.summary.fund.name}`,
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
    metaInfo.createSpan({
      cls: "finplans-modal-badge",
      text: `Balance: ${formatMoney(this.summary.balance, this.moneyFormat)}`
    });
    if (this.summary.fund.target !== undefined && this.summary.fund.target > 0) {
      metaInfo.createSpan({
        cls: "finplans-modal-submeta",
        text: `Target: ${formatMoney(this.summary.fund.target, this.moneyFormat)}`
      });
    }

    if (this.callbacks.onOpenOptions) {
      const onOpenOptions = this.callbacks.onOpenOptions;
      const moreBtn = metaRow.createEl("button", {
        cls: "finplans-icon-btn finplans-modal-more-btn",
        attr: {
          type: "button",
          "aria-label": `Options for ${this.summary.fund.name}`
        }
      });
      setIcon(moreBtn, "more-vertical");
      moreBtn.addEventListener("click", (evt) => {
        onOpenOptions(evt, () => this.close());
      });
    }

    const segmented = bodyEl.createDiv({ cls: "finplans-segmented finplans-segmented-3" });
    const tabs: Array<{ id: FundActionTab; label: string }> = [
      { id: "move", label: "Move" },
      { id: "deposit", label: "Deposit" },
      { id: "withdraw", label: "Withdraw" }
    ];

    for (const tab of tabs) {
      const btn = segmented.createEl("button", {
        cls: this.activeTab === tab.id
          ? "finplans-segmented-btn is-active"
          : "finplans-segmented-btn",
        text: tab.label,
        attr: { type: "button" }
      });
      btn.addEventListener("click", () => {
        if (this.activeTab !== tab.id) {
          this.activeTab = tab.id;
          this.renderBody();
        }
      });
    }

    if (this.activeTab === "move") {
      this.renderMoveForm(bodyEl, contentEl);
    } else if (this.activeTab === "deposit") {
      this.renderDepositForm(bodyEl, contentEl);
    } else {
      this.renderWithdrawForm(bodyEl, contentEl);
    }
  }

  private renderMoveForm(container: HTMLElement, modalContentEl: HTMLElement): void {
    const sym = this.moneyFormat.currencySymbol;
    const otherFunds = this.allFunds.filter((f) => f.fund.id !== this.summary.fund.id);
    const formId = nextModalFormId("finplans-fund-move-form");
    const form = container.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    const targetToggle = form.createDiv({ cls: "finplans-segmented" });
    const toMonthBtn = targetToggle.createEl("button", {
      cls: this.moveTargetKind === "month"
        ? "finplans-segmented-btn is-active"
        : "finplans-segmented-btn",
      text: "To month",
      attr: { type: "button" }
    });
    const toFundBtn = targetToggle.createEl("button", {
      cls: this.moveTargetKind === "fund"
        ? "finplans-segmented-btn is-active"
        : "finplans-segmented-btn",
      text: "To fund",
      attr: { type: "button" }
    });

    toMonthBtn.addEventListener("click", () => {
      if (this.moveTargetKind !== "month") {
        this.moveTargetKind = "month";
        this.renderBody();
      }
    });
    toFundBtn.addEventListener("click", () => {
      if (this.moveTargetKind !== "fund") {
        this.moveTargetKind = "fund";
        this.renderBody();
      }
    });

    let destDisabled = false;

    if (this.moveTargetKind === "month") {
      if (this.existingMonths.length === 0) {
        form.createDiv({
          cls: "finplans-hint",
          text: "Plan a month first."
        });
        destDisabled = true;
      } else {
        const destField = form.createDiv({ cls: "finplans-field" });
        destField.createEl("label", {
          cls: "finplans-label",
          text: "Destination month",
          attr: { for: "finplans-fund-dest-month" }
        });
        const monthSelect = destField.createEl("select", {
          cls: "finplans-select",
          attr: { id: "finplans-fund-dest-month" }
        });

        const selectedMonth = this.draftMonth && this.existingMonths.includes(this.draftMonth)
          ? this.draftMonth
          : (getDefaultFundTargetMonth(this.existingMonths, this.currentMonth) ?? this.existingMonths[0] ?? "");
        this.draftMonth = selectedMonth;

        for (const monthKey of this.existingMonths) {
          const label = monthKey === this.currentMonth
            ? `${formatMonthLabel(monthKey)} (current)`
            : formatMonthLabel(monthKey);
          const opt = monthSelect.createEl("option", {
            text: label,
            attr: { value: monthKey }
          });
          if (monthKey === selectedMonth) {
            opt.selected = true;
          }
        }
        monthSelect.addEventListener("change", () => {
          this.draftMonth = monthSelect.value;
        });

        if (!this.existingMonths.includes(this.currentMonth)) {
          destField.createDiv({
            cls: "finplans-hint",
            text: `${formatMonthLabel(this.currentMonth)} is not set up yet.`
          });
        }
      }
    } else {
      if (otherFunds.length === 0) {
        form.createDiv({
          cls: "finplans-hint",
          text: "Create another fund to transfer between funds."
        });
        destDisabled = true;
      } else {
        const destField = form.createDiv({ cls: "finplans-field" });
        destField.createEl("label", {
          cls: "finplans-label",
          text: "Destination fund",
          attr: { for: "finplans-fund-dest-fund" }
        });
        const fundSelect = destField.createEl("select", {
          cls: "finplans-select",
          attr: { id: "finplans-fund-dest-fund" }
        });

        const selectedId =
          this.draftTargetFundId && otherFunds.some((f) => f.fund.id === this.draftTargetFundId)
            ? this.draftTargetFundId
            : (otherFunds[0]?.fund.id ?? "");
        this.draftTargetFundId = selectedId;

        for (const item of otherFunds) {
          const opt = fundSelect.createEl("option", {
            text: `${item.fund.name} (${formatMoney(item.balance, this.moneyFormat)})`,
            attr: { value: item.fund.id }
          });
          if (item.fund.id === selectedId) {
            opt.selected = true;
          }
        }
        fundSelect.addEventListener("change", () => {
          this.draftTargetFundId = fundSelect.value;
        });
      }
    }

    const noBalance = this.summary.balance <= 0;
    if (noBalance) {
      form.createDiv({
        cls: "finplans-hint",
        text: "Deposit money into this fund before moving it."
      });
    }

    const amountField = form.createDiv({ cls: "finplans-field" });
    const amountHeader = amountField.createDiv({ cls: "finplans-field-header-row" });
    amountHeader.createEl("label", {
      cls: "finplans-label",
      text: `Amount (${sym})`,
      attr: { for: "finplans-fund-move-amount" }
    });
    let quickFillBtn: HTMLButtonElement | null = null;
    if (this.summary.balance > 0) {
      quickFillBtn = amountHeader.createEl("button", {
        cls: "finplans-quick-fill-btn",
        text: `Use balance (${formatMoney(this.summary.balance, this.moneyFormat)})`,
        attr: { type: "button" }
      });
    }

    const amountInput = amountField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-fund-move-amount",
        type: "text",
        inputmode: "decimal",
        enterkeyhint: "next",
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
      if (parsed > this.summary.balance) {
        afterHint.addClass("is-negative");
        afterHint.setText(`${prefix}Exceeds fund balance`);
      } else {
        afterHint.setText(
          `${prefix}Balance after: ${formatMoney(this.summary.balance - parsed, this.moneyFormat)}`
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

    const noteField = form.createDiv({ cls: "finplans-field" });
    noteField.createEl("label", {
      cls: "finplans-label",
      text: "Note (optional)",
      attr: { for: "finplans-fund-move-note" }
    });
    const noteInput = noteField.createEl("input", {
      cls: "finplans-input",
      attr: {
        id: "finplans-fund-move-note",
        type: "text",
        enterkeyhint: "done",
        placeholder: "Optional note..."
      }
    });
    noteInput.value = this.draftNote;
    noteInput.addEventListener("input", () => {
      this.draftNote = noteInput.value;
    });
    attachKeyboardSafeFocus(noteInput, noteField);

    const submitLabel = this.moveTargetKind === "month" ? "Move to month" : "Move to fund";
    const { errorEl, submitBtn } = createPinnedModalFooter(
      modalContentEl,
      formId,
      submitLabel
    );
    submitBtn.disabled = destDisabled || noBalance;

    if (quickFillBtn) {
      quickFillBtn.addEventListener("click", () => {
        amountInput.value = formatInputAmount(this.summary.balance);
        updateAfterHint();
        errorEl.setText("");
        if (!submitBtn.disabled) {
          submitBtn.focus();
        }
      });
    }

    form.addEventListener("submit", (evt) => {
      evt.preventDefault();
      if (this.isSubmitting || destDisabled || noBalance) {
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
      if (parsed > this.summary.balance) {
        errorEl.setText("Amount exceeds the current fund balance.");
        amountInput.focus();
        return;
      }

      const note = noteInput.value.trim();

      if (this.moveTargetKind === "month") {
        const targetMonth = this.draftMonth;
        if (!targetMonth || !this.existingMonths.includes(targetMonth)) {
          errorEl.setText("Select a valid destination month.");
          return;
        }
        this.isSubmitting = true;
        submitBtn.disabled = true;
        errorEl.setText("");

        void (async () => {
          try {
            await this.callbacks.onMoveToMonth(targetMonth, parsed, note);
            this.close();
          } catch (err) {
            this.isSubmitting = false;
            submitBtn.disabled = false;
            const message = err instanceof Error ? err.message : "Failed to move money.";
            errorEl.setText(message);
            new Notice(message);
          }
        })();
        return;
      }

      const targetFund = otherFunds.find((f) => f.fund.id === this.draftTargetFundId)?.fund;
      if (!targetFund) {
        errorEl.setText("Select a valid destination fund.");
        return;
      }

      this.isSubmitting = true;
      submitBtn.disabled = true;
      errorEl.setText("");

      void (async () => {
        try {
          await this.callbacks.onMoveToFund(targetFund, parsed, note);
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to move money.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    if (!destDisabled && !noBalance) {
      window.setTimeout(() => {
        amountInput.focus();
      }, 0);
    }
  }

  private renderDepositForm(container: HTMLElement, modalContentEl: HTMLElement): void {
    const sym = this.moneyFormat.currencySymbol;
    const formId = nextModalFormId("finplans-fund-deposit-form");
    const form = container.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    const amountField = form.createDiv({ cls: "finplans-field" });
    amountField.createEl("label", {
      cls: "finplans-label",
      text: `Amount (${sym})`,
      attr: { for: "finplans-fund-deposit-amount" }
    });
    const amountInput = amountField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-fund-deposit-amount",
        type: "text",
        inputmode: "decimal",
        enterkeyhint: "next",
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
      if (parsed === null) {
        afterHint.setText("");
        return;
      }
      const prefix = formatExpressionPrefix(amountInput.value, parsed, this.moneyFormat);
      afterHint.setText(
        `${prefix}Balance after: ${formatMoney(this.summary.balance + parsed, this.moneyFormat)}`
      );
    };
    attachMoneyMathInput(amountInput, {
      currencySymbol: sym,
      moneyFormat: this.moneyFormat,
      allowZero: false,
      onChange: updateAfterHint
    });
    updateAfterHint();

    const noteField = form.createDiv({ cls: "finplans-field" });
    noteField.createEl("label", {
      cls: "finplans-label",
      text: "Note (optional)",
      attr: { for: "finplans-fund-deposit-note" }
    });
    const noteInput = noteField.createEl("input", {
      cls: "finplans-input",
      attr: {
        id: "finplans-fund-deposit-note",
        type: "text",
        enterkeyhint: "done",
        placeholder: "Starting balance, savings..."
      }
    });
    noteInput.value = this.draftNote;
    noteInput.addEventListener("input", () => {
      this.draftNote = noteInput.value;
    });
    attachKeyboardSafeFocus(noteInput, noteField);

    const { errorEl, submitBtn } = createPinnedModalFooter(
      modalContentEl,
      formId,
      "Deposit"
    );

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
          await this.callbacks.onDeposit(parsed, noteInput.value.trim());
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to save deposit.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    window.setTimeout(() => {
      amountInput.focus();
    }, 0);
  }

  private renderWithdrawForm(container: HTMLElement, modalContentEl: HTMLElement): void {
    const sym = this.moneyFormat.currencySymbol;
    const formId = nextModalFormId("finplans-fund-withdraw-form");
    const form = container.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    const noBalance = this.summary.balance <= 0;
    if (noBalance) {
      form.createDiv({
        cls: "finplans-hint",
        text: "This fund has no balance to withdraw."
      });
    }

    const amountField = form.createDiv({ cls: "finplans-field" });
    const amountHeader = amountField.createDiv({ cls: "finplans-field-header-row" });
    amountHeader.createEl("label", {
      cls: "finplans-label",
      text: `Amount (${sym})`,
      attr: { for: "finplans-fund-withdraw-amount" }
    });
    let quickFillBtn: HTMLButtonElement | null = null;
    if (this.summary.balance > 0) {
      quickFillBtn = amountHeader.createEl("button", {
        cls: "finplans-quick-fill-btn",
        text: `Use balance (${formatMoney(this.summary.balance, this.moneyFormat)})`,
        attr: { type: "button" }
      });
    }

    const amountInput = amountField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-fund-withdraw-amount",
        type: "text",
        inputmode: "decimal",
        enterkeyhint: "next",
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
      if (parsed > this.summary.balance) {
        afterHint.addClass("is-negative");
        afterHint.setText(`${prefix}Exceeds fund balance`);
      } else {
        afterHint.setText(
          `${prefix}Balance after: ${formatMoney(this.summary.balance - parsed, this.moneyFormat)}`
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

    const noteField = form.createDiv({ cls: "finplans-field" });
    noteField.createEl("label", {
      cls: "finplans-label",
      text: "Note (optional)",
      attr: { for: "finplans-fund-withdraw-note" }
    });
    const noteInput = noteField.createEl("input", {
      cls: "finplans-input",
      attr: {
        id: "finplans-fund-withdraw-note",
        type: "text",
        enterkeyhint: "done",
        placeholder: "Purchase, payment..."
      }
    });
    noteInput.value = this.draftNote;
    noteInput.addEventListener("input", () => {
      this.draftNote = noteInput.value;
    });
    attachKeyboardSafeFocus(noteInput, noteField);

    const { errorEl, submitBtn } = createPinnedModalFooter(
      modalContentEl,
      formId,
      "Withdraw"
    );
    submitBtn.disabled = noBalance;

    if (quickFillBtn) {
      quickFillBtn.addEventListener("click", () => {
        amountInput.value = formatInputAmount(this.summary.balance);
        updateAfterHint();
        errorEl.setText("");
        submitBtn.focus();
      });
    }

    form.addEventListener("submit", (evt) => {
      evt.preventDefault();
      if (this.isSubmitting || noBalance) {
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
      if (parsed > this.summary.balance) {
        errorEl.setText("Amount exceeds the current fund balance.");
        amountInput.focus();
        return;
      }

      this.isSubmitting = true;
      submitBtn.disabled = true;
      errorEl.setText("");

      void (async () => {
        try {
          await this.callbacks.onWithdraw(parsed, noteInput.value.trim());
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to save withdrawal.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    if (!noBalance) {
      window.setTimeout(() => {
        amountInput.focus();
      }, 0);
    }
  }
}
