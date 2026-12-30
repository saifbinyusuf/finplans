import {
  attachKeyboardAwareLayout,
  createPinnedModalFooter,
  nextModalFormId,
  setModalHeaderSubtitle
} from "./keyboardLayout";
import { type App, Modal, Notice, setIcon } from "obsidian";
import { formatLocalDateTime } from "../logic/budget";
import { resolveFundDisplayName } from "../logic/funds";
import { formatInputAmount, formatMoney, parseMoneyInput } from "../logic/money";
import type {
  ExtraIncome,
  Fund,
  FundSummary,
  FundTransaction,
  MinorUnits,
  MoneyFormatOptions,
  MonthBudgetSummary,
  MonthlyPlan,
  TimeFormat
} from "../types";
import { FundFormModal } from "./FundFormModal";
import { attachTwoTapConfirm } from "./confirmTap";
import {
  attachKeyboardSafeFocus,
  attachMoneyMathInput,
  formatExpressionPrefix
} from "./moneyInput";

export type IncomeActionTab = "add" | "move-to-fund" | "change";

export interface IncomeModalSnapshot {
  plan: MonthlyPlan;
  summary: MonthBudgetSummary;
  funds: FundSummary[];
  fundsById: Map<string, Fund>;
}

export interface IncomeActionCallbacks {
  onAddIncome: (amount: MinorUnits, note: string) => Promise<IncomeModalSnapshot>;
  onChangeBaseIncome: (newBaseIncome: MinorUnits) => Promise<IncomeModalSnapshot>;
  onDeleteExtraIncome: (extraIncomeId: string) => Promise<IncomeModalSnapshot>;
  onMoveToFund: (fund: Fund, amount: MinorUnits, note: string) => Promise<IncomeModalSnapshot>;
  onDeleteFundTransaction: (filePath: string) => Promise<IncomeModalSnapshot>;
  onCreateFund: (
    name: string,
    target?: MinorUnits
  ) => Promise<{ snapshot: IncomeModalSnapshot; fund: Fund }>;
}

type ActivityItem =
  | { kind: "extra"; createdAt: string; entry: ExtraIncome }
  | { kind: "fund"; createdAt: string; tx: FundTransaction };

/**
 * Segmented 3-option modal opened on Income or Unallocated card tap:
 * - "Add" appends an entry to `extra_incomes`.
 * - "Move to fund" moves money from this month into a global fund.
 * - "Change base" updates `base_income`.
 * Displays unified extra-income and fund-transfer activity underneath.
 */
export class IncomeActionModal extends Modal {
  private activeTab: IncomeActionTab;
  private isSubmitting = false;
  private draftAmount = "";
  private draftNote = "";
  private draftFundAmount = "";
  private draftFundNote = "";
  private draftFundId: string | null;
  private draftBase: string | null = null;
  private stopKeyboardWatch: (() => void) | null = null;

  constructor(
    app: App,
    private snapshot: IncomeModalSnapshot,
    private readonly moneyFormat: MoneyFormatOptions,
    private readonly timeFormat: TimeFormat,
    private readonly callbacks: IncomeActionCallbacks,
    initialTab: IncomeActionTab = "add"
  ) {
    super(app);
    this.activeTab = initialTab;
    this.draftFundId = snapshot.funds[0]?.fund.id ?? null;
  }

  onOpen(): void {
    this.setTitle("Monthly income");
    this.containerEl.addClass("finplans-modal-container");
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = attachKeyboardAwareLayout(this.containerEl);
    this.modalEl.addClass("finplans-modal", "finplans-modal-pinned", "finplans-modal-wide");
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

    const bodyEl = contentEl.createDiv({ cls: "finplans-modal-body" });
    const { plan, summary } = this.snapshot;

    setModalHeaderSubtitle(this.titleEl, {
      primaryText: `Total: ${formatMoney(summary.totalIncome, this.moneyFormat)}`,
      secondaryText: `Base: ${formatMoney(plan.baseIncome, this.moneyFormat)}`
    });

    const metaRow = bodyEl.createDiv({ cls: "finplans-modal-meta" });
    const metaInfo = metaRow.createDiv({ cls: "finplans-modal-meta-info" });
    metaInfo.createSpan({
      cls: "finplans-modal-badge",
      text: `Total: ${formatMoney(summary.totalIncome, this.moneyFormat)}`
    });
    metaInfo.createSpan({
      cls: "finplans-modal-submeta",
      text: `Base: ${formatMoney(plan.baseIncome, this.moneyFormat)}`
    });

    const segmented = bodyEl.createDiv({ cls: "finplans-segmented finplans-segmented-3" });
    const tabs: Array<{ id: IncomeActionTab; label: string }> = [
      { id: "add", label: "Add" },
      { id: "move-to-fund", label: "Move to fund" },
      { id: "change", label: "Change base" }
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

    if (this.activeTab === "add") {
      this.renderAddIncomeForm(bodyEl, contentEl);
    } else if (this.activeTab === "move-to-fund") {
      this.renderMoveToFundForm(bodyEl, contentEl);
    } else {
      this.renderChangeBaseForm(bodyEl, contentEl);
    }

    if (plan.extraIncomes.length > 0 || summary.fundTransactions.length > 0) {
      this.renderActivityList(bodyEl);
    }
  }

  private renderAddIncomeForm(container: HTMLElement, modalContentEl: HTMLElement): void {
    const sym = this.moneyFormat.currencySymbol;
    const formId = nextModalFormId("finplans-income-add-form");
    const form = container.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    const amountField = form.createDiv({ cls: "finplans-field" });
    amountField.createEl("label", {
      cls: "finplans-label",
      text: `Amount to add (${sym})`,
      attr: { for: "finplans-income-add" }
    });
    const amountInput = amountField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-income-add",
        type: "text",
        inputmode: "decimal",
        enterkeyhint: "next",
        placeholder: "0"
      }
    });
    amountInput.value = this.draftAmount;
    attachMoneyMathInput(amountInput, {
      currencySymbol: sym,
      moneyFormat: this.moneyFormat,
      allowZero: false,
      showStandalonePreview: true,
      onChange: () => {
        this.draftAmount = amountInput.value;
      }
    });

    const noteField = form.createDiv({ cls: "finplans-field" });
    noteField.createEl("label", {
      cls: "finplans-label",
      text: "Note (optional)",
      attr: { for: "finplans-income-note" }
    });
    const noteInput = noteField.createEl("input", {
      cls: "finplans-input",
      attr: {
        id: "finplans-income-note",
        type: "text",
        enterkeyhint: "done",
        placeholder: "Freelance, bonus, refund..."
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
      "Add income"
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
          this.snapshot = await this.callbacks.onAddIncome(parsed, noteInput.value.trim());
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to add income.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    window.setTimeout(() => {
      amountInput.focus();
    }, 0);
  }

  private renderMoveToFundForm(container: HTMLElement, modalContentEl: HTMLElement): void {
    const { funds, summary } = this.snapshot;
    const sym = this.moneyFormat.currencySymbol;

    if (funds.length === 0) {
      const emptyBox = container.createDiv({ cls: "finplans-empty-state finplans-empty-action" });
      emptyBox.createDiv({ text: "No funds yet." });
      const createBtn = emptyBox.createEl("button", {
        cls: "mod-cta finplans-btn-compact",
        text: "Create fund",
        attr: { type: "button" }
      });
      createBtn.addEventListener("click", () => {
        new FundFormModal(this.app, sym, {
          mode: "create",
          title: "Create fund",
          onSubmit: async (name, target) => {
            const created = await this.callbacks.onCreateFund(name, target);
            this.snapshot = created.snapshot;
            this.draftFundId = created.fund.id;
            this.renderBody();
          }
        }).open();
      });
      return;
    }

    const formId = nextModalFormId("finplans-income-fund-form");
    const form = container.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    const fundField = form.createDiv({ cls: "finplans-field" });
    fundField.createEl("label", {
      cls: "finplans-label",
      text: "Destination fund",
      attr: { for: "finplans-income-dest-fund" }
    });
    const fundSelect = fundField.createEl("select", {
      cls: "finplans-select",
      attr: { id: "finplans-income-dest-fund" }
    });

    const selectedFundId =
      this.draftFundId && funds.some((f) => f.fund.id === this.draftFundId)
        ? this.draftFundId
        : (funds[0]?.fund.id ?? "");
    this.draftFundId = selectedFundId;

    for (const item of funds) {
      const opt = fundSelect.createEl("option", {
        text: `${item.fund.name} (${formatMoney(item.balance, this.moneyFormat)})`,
        attr: { value: item.fund.id }
      });
      if (item.fund.id === selectedFundId) {
        opt.selected = true;
      }
    }
    fundSelect.addEventListener("change", () => {
      this.draftFundId = fundSelect.value;
    });

    const amountField = form.createDiv({ cls: "finplans-field" });
    const amountHeader = amountField.createDiv({ cls: "finplans-field-header-row" });
    amountHeader.createEl("label", {
      cls: "finplans-label",
      text: `Amount (${sym})`,
      attr: { for: "finplans-income-fund-amount" }
    });
    let quickFillBtn: HTMLButtonElement | null = null;
    if (summary.unallocated > 0) {
      quickFillBtn = amountHeader.createEl("button", {
        cls: "finplans-quick-fill-btn",
        text: `Use unallocated (${formatMoney(summary.unallocated, this.moneyFormat)})`,
        attr: { type: "button" }
      });
    }

    const amountInput = amountField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-income-fund-amount",
        type: "text",
        inputmode: "decimal",
        enterkeyhint: "next",
        placeholder: "0"
      }
    });
    amountInput.value = this.draftFundAmount;

    const afterHint = amountField.createDiv({
      cls: "finplans-hint",
      attr: { "aria-live": "polite" }
    });
    const updateAfterHint = (): void => {
      this.draftFundAmount = amountInput.value;
      const parsed = parseMoneyInput(amountInput.value, {
        allowZero: false,
        currencySymbol: sym
      });
      afterHint.removeClass("is-negative");
      if (parsed === null) {
        afterHint.setText("");
        return;
      }
      const nextUnallocated = summary.unallocated - parsed;
      const prefix = formatExpressionPrefix(amountInput.value, parsed, this.moneyFormat);
      if (nextUnallocated < 0) {
        afterHint.addClass("is-negative");
      }
      afterHint.setText(
        `${prefix}Unallocated after: ${formatMoney(nextUnallocated, this.moneyFormat)}`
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
      attr: { for: "finplans-income-fund-note" }
    });
    const noteInput = noteField.createEl("input", {
      cls: "finplans-input",
      attr: {
        id: "finplans-income-fund-note",
        type: "text",
        enterkeyhint: "done",
        placeholder: "Monthly savings, house fund..."
      }
    });
    noteInput.value = this.draftFundNote;
    noteInput.addEventListener("input", () => {
      this.draftFundNote = noteInput.value;
    });
    attachKeyboardSafeFocus(noteInput, noteField);

    const { errorEl, submitBtn } = createPinnedModalFooter(
      modalContentEl,
      formId,
      "Move to fund"
    );

    if (quickFillBtn) {
      quickFillBtn.addEventListener("click", () => {
        amountInput.value = formatInputAmount(summary.unallocated);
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

      const targetFund = funds.find((f) => f.fund.id === this.draftFundId)?.fund;
      if (!targetFund) {
        errorEl.setText("Select a destination fund.");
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
          this.snapshot = await this.callbacks.onMoveToFund(
            targetFund,
            parsed,
            noteInput.value.trim()
          );
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to move money to fund.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    window.setTimeout(() => {
      amountInput.focus();
    }, 0);
  }

  private renderChangeBaseForm(container: HTMLElement, modalContentEl: HTMLElement): void {
    const { plan, summary } = this.snapshot;
    const sym = this.moneyFormat.currencySymbol;
    const formId = nextModalFormId("finplans-income-base-form");
    const form = container.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    const baseField = form.createDiv({ cls: "finplans-field" });
    baseField.createEl("label", {
      cls: "finplans-label",
      text: `Base income (${sym})`,
      attr: { for: "finplans-income-base" }
    });
    const baseInput = baseField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-income-base",
        type: "text",
        inputmode: "decimal",
        enterkeyhint: "done",
        placeholder: "0"
      }
    });
    baseInput.value = this.draftBase ?? formatInputAmount(plan.baseIncome);
    attachMoneyMathInput(baseInput, {
      currencySymbol: sym,
      moneyFormat: this.moneyFormat,
      allowZero: true,
      showStandalonePreview: true,
      onChange: () => {
        this.draftBase = baseInput.value;
      }
    });

    if (summary.extraIncomeTotal > 0) {
      form.createDiv({
        cls: "finplans-hint",
        text: `Extra added: +${formatMoney(summary.extraIncomeTotal, this.moneyFormat)}`
      });
    }
    if (summary.fundTransfersNet !== 0) {
      const sign = summary.fundTransfersNet > 0 ? "+" : "-";
      form.createDiv({
        cls: "finplans-hint",
        text: `Fund transfers: ${sign}${formatMoney(Math.abs(summary.fundTransfersNet), this.moneyFormat)}`
      });
    }

    const { errorEl, submitBtn } = createPinnedModalFooter(
      modalContentEl,
      formId,
      "Save income"
    );

    form.addEventListener("submit", (evt) => {
      evt.preventDefault();
      if (this.isSubmitting) {
        return;
      }

      const parsed = parseMoneyInput(baseInput.value, {
        allowZero: true,
        currencySymbol: sym
      });
      if (parsed === null) {
        errorEl.setText("Enter a valid non-negative amount.");
        baseInput.focus();
        return;
      }

      this.isSubmitting = true;
      submitBtn.disabled = true;
      errorEl.setText("");

      void (async () => {
        try {
          this.snapshot = await this.callbacks.onChangeBaseIncome(parsed);
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to update income.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    window.setTimeout(() => {
      baseInput.focus();
      baseInput.select();
    }, 0);
  }

  private renderActivityList(container: HTMLElement): void {
    const { plan, summary } = this.snapshot;
    const section = container.createDiv({ cls: "finplans-extra-list-section" });
    section.createDiv({
      cls: "finplans-section-subtitle",
      text: "Income activity"
    });

    const items: ActivityItem[] = [
      ...plan.extraIncomes.map((entry): ActivityItem => ({
        kind: "extra",
        createdAt: entry.createdAt,
        entry
      })),
      ...summary.fundTransactions.map((tx): ActivityItem => ({
        kind: "fund",
        createdAt: tx.createdAt,
        tx
      }))
    ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const list = section.createDiv({ cls: "finplans-entry-list" });
    for (const item of items) {
      if (item.kind === "extra") {
        this.renderExtraIncomeRow(list, item.entry);
      } else {
        this.renderFundTransactionRow(list, item.tx);
      }
    }
  }

  private renderExtraIncomeRow(list: HTMLElement, entry: ExtraIncome): void {
    const row = list.createDiv({ cls: "finplans-entry-row" });
    const info = row.createDiv({ cls: "finplans-entry-info" });
    info.createSpan({
      cls: "finplans-entry-amount is-positive",
      text: `+${formatMoney(entry.amount, this.moneyFormat)}`
    });
    const metaParts: string[] = [];
    if (entry.note) {
      metaParts.push(entry.note);
    }
    if (entry.createdAt) {
      metaParts.push(formatLocalDateTime(entry.createdAt, this.timeFormat));
    }
    if (metaParts.length > 0) {
      info.createSpan({
        cls: "finplans-entry-meta",
        text: metaParts.join(" · ")
      });
    }

    const delBtn = row.createEl("button", {
      cls: "finplans-icon-btn finplans-danger-icon",
      attr: {
        type: "button",
        "aria-label": "Delete extra income entry"
      }
    });
    setIcon(delBtn, "trash-2");

    attachTwoTapConfirm(delBtn, () => {
      if (this.isSubmitting) {
        return;
      }
      this.isSubmitting = true;
      delBtn.disabled = true;

      void (async () => {
        try {
          this.snapshot = await this.callbacks.onDeleteExtraIncome(entry.id);
          this.isSubmitting = false;
          this.renderBody();
        } catch (err) {
          this.isSubmitting = false;
          delBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to remove income entry.";
          new Notice(message);
        }
      })();
    });
  }

  private renderFundTransactionRow(list: HTMLElement, tx: FundTransaction): void {
    const isOutflow = tx.type === "month_to_fund";
    const fundName = isOutflow
      ? resolveFundDisplayName(tx.toFundId, tx.toFundName, this.snapshot.fundsById)
      : resolveFundDisplayName(tx.fromFundId, tx.fromFundName, this.snapshot.fundsById);

    const row = list.createDiv({ cls: "finplans-entry-row" });
    const info = row.createDiv({ cls: "finplans-entry-info" });
    info.createSpan({
      cls: isOutflow ? "finplans-entry-amount is-negative" : "finplans-entry-amount is-positive",
      text: `${isOutflow ? "-" : "+"}${formatMoney(tx.amount, this.moneyFormat)}`
    });

    const metaParts: string[] = [isOutflow ? `To ${fundName}` : `From ${fundName}`];
    if (tx.note) {
      metaParts.push(tx.note);
    }
    if (tx.createdAt) {
      metaParts.push(formatLocalDateTime(tx.createdAt, this.timeFormat));
    }
    info.createSpan({
      cls: "finplans-entry-meta",
      text: metaParts.join(" · ")
    });

    const delBtn = row.createEl("button", {
      cls: "finplans-icon-btn finplans-danger-icon",
      attr: {
        type: "button",
        "aria-label": "Delete fund transfer"
      }
    });
    setIcon(delBtn, "trash-2");

    attachTwoTapConfirm(delBtn, () => {
      if (this.isSubmitting) {
        return;
      }
      this.isSubmitting = true;
      delBtn.disabled = true;

      void (async () => {
        try {
          this.snapshot = await this.callbacks.onDeleteFundTransaction(tx.filePath);
          this.isSubmitting = false;
          this.renderBody();
        } catch (err) {
          this.isSubmitting = false;
          delBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to remove transfer.";
          new Notice(message);
        }
      })();
    });
  }
}
