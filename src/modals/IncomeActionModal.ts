import { type App, Modal, Notice, setIcon } from "obsidian";
import { formatLocalDateTime } from "../logic/budget";
import { formatInputAmount, formatMoney, parseMoneyInput } from "../logic/money";
import type {
  ExtraIncome,
  MinorUnits,
  MoneyFormatOptions,
  MonthlyPlan,
  TimeFormat
} from "../types";
import { attachTwoTapConfirm } from "./confirmTap";
import { attachKeyboardSafeFocus, attachMoneyShorthand } from "./moneyInput";

type IncomeActionTab = "add" | "change";

export interface IncomeActionCallbacks {
  onAddIncome: (amount: MinorUnits, note: string) => Promise<MonthlyPlan>;
  onChangeBaseIncome: (newBaseIncome: MinorUnits) => Promise<MonthlyPlan>;
  onDeleteExtraIncome: (extraIncomeId: string) => Promise<MonthlyPlan>;
}

/**
 * Segmented 2-option modal opened on Income card tap:
 * - "Add to income" appends an entry to `extra_incomes`.
 * - "Change income amount" updates `base_income`, showing any extra income breakdown underneath.
 */
export class IncomeActionModal extends Modal {
  private activeTab: IncomeActionTab = "add";
  private isSubmitting = false;
  private draftAmount = "";
  private draftNote = "";
  private draftBase: string | null = null;

  constructor(
    app: App,
    private plan: MonthlyPlan,
    private readonly moneyFormat: MoneyFormatOptions,
    private readonly timeFormat: TimeFormat,
    private readonly callbacks: IncomeActionCallbacks
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle("Monthly income");
    this.containerEl.addClass("finplans-modal-container");
    this.modalEl.addClass("finplans-modal");
    this.renderBody();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private getExtraTotal(): MinorUnits {
    let total = 0;
    for (const item of this.plan.extraIncomes) {
      total += item.amount;
    }
    return total;
  }

  private renderBody(): void {
    const { contentEl } = this;
    contentEl.empty();

    const extraTotal = this.getExtraTotal();
    const totalIncome = this.plan.baseIncome + extraTotal;

    const metaRow = contentEl.createDiv({ cls: "finplans-modal-meta" });
    metaRow.createSpan({
      cls: "finplans-modal-badge",
      text: `Total: ${formatMoney(totalIncome, this.moneyFormat)}`
    });
    metaRow.createSpan({
      cls: "finplans-modal-submeta",
      text: `Base: ${formatMoney(this.plan.baseIncome, this.moneyFormat)}`
    });

    const segmented = contentEl.createDiv({ cls: "finplans-segmented" });
    const addTabBtn = segmented.createEl("button", {
      cls: this.activeTab === "add"
        ? "finplans-segmented-btn is-active"
        : "finplans-segmented-btn",
      text: "Add to income",
      attr: { type: "button" }
    });
    const changeTabBtn = segmented.createEl("button", {
      cls: this.activeTab === "change"
        ? "finplans-segmented-btn is-active"
        : "finplans-segmented-btn",
      text: "Change income amount",
      attr: { type: "button" }
    });

    addTabBtn.addEventListener("click", () => {
      if (this.activeTab !== "add") {
        this.activeTab = "add";
        this.renderBody();
      }
    });

    changeTabBtn.addEventListener("click", () => {
      if (this.activeTab !== "change") {
        this.activeTab = "change";
        this.renderBody();
      }
    });

    if (this.activeTab === "add") {
      this.renderAddIncomeForm(contentEl);
    } else {
      this.renderChangeBaseForm(contentEl, extraTotal);
    }

    if (this.plan.extraIncomes.length > 0) {
      this.renderExtraIncomesList(contentEl);
    }
  }

  private renderAddIncomeForm(container: HTMLElement): void {
    const sym = this.moneyFormat.currencySymbol;
    const form = container.createEl("form", { cls: "finplans-form" });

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
        placeholder: "0"
      }
    });
    amountInput.value = this.draftAmount;
    attachMoneyShorthand(amountInput, sym, () => {
      this.draftAmount = amountInput.value;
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
        placeholder: "Freelance, bonus, refund..."
      }
    });
    noteInput.value = this.draftNote;
    noteInput.addEventListener("input", () => {
      this.draftNote = noteInput.value;
    });
    attachKeyboardSafeFocus(noteInput, noteField);

    const errorEl = form.createDiv({ cls: "finplans-form-error" });

    const actions = form.createDiv({ cls: "finplans-modal-actions" });
    const submitBtn = actions.createEl("button", {
      cls: "mod-cta finplans-btn-primary",
      text: "Add income",
      attr: { type: "submit" }
    });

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
          this.plan = await this.callbacks.onAddIncome(parsed, noteInput.value.trim());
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

  private renderChangeBaseForm(container: HTMLElement, extraTotal: MinorUnits): void {
    const sym = this.moneyFormat.currencySymbol;
    const form = container.createEl("form", { cls: "finplans-form" });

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
        placeholder: "0"
      }
    });
    baseInput.value = this.draftBase ?? formatInputAmount(this.plan.baseIncome);
    attachMoneyShorthand(baseInput, sym, () => {
      this.draftBase = baseInput.value;
    });

    if (extraTotal > 0) {
      form.createDiv({
        cls: "finplans-hint",
        text: `Extra added: +${formatMoney(extraTotal, this.moneyFormat)}`
      });
    }

    const errorEl = form.createDiv({ cls: "finplans-form-error" });

    const actions = form.createDiv({ cls: "finplans-modal-actions" });
    const submitBtn = actions.createEl("button", {
      cls: "mod-cta finplans-btn-primary",
      text: "Save income",
      attr: { type: "submit" }
    });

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
          this.plan = await this.callbacks.onChangeBaseIncome(parsed);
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

  private renderExtraIncomesList(container: HTMLElement): void {
    const section = container.createDiv({ cls: "finplans-extra-list-section" });
    section.createDiv({
      cls: "finplans-section-subtitle",
      text: "Extra income entries"
    });

    const list = section.createDiv({ cls: "finplans-entry-list" });
    const entries = [...this.plan.extraIncomes].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );

    for (const entry of entries) {
      this.renderExtraIncomeRow(list, entry);
    }
  }

  private renderExtraIncomeRow(list: HTMLElement, entry: ExtraIncome): void {
    const row = list.createDiv({ cls: "finplans-entry-row" });
    const info = row.createDiv({ cls: "finplans-entry-info" });
    info.createSpan({
      cls: "finplans-entry-amount",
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
          this.plan = await this.callbacks.onDeleteExtraIncome(entry.id);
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
}
