import { type App, Modal, Notice, setIcon } from "obsidian";
import { formatLocalTime, groupByLocalDay } from "../logic/budget";
import { resolveExpenseCategory } from "../logic/categories";
import { formatMoney } from "../logic/money";
import { attachTwoTapConfirm } from "./confirmTap";
import {
  DEFAULT_EXPENSE_CATEGORIES,
  type ExpenseCategoryDef,
  type ExpenseEntry,
  type MoneyFormatOptions,
  type PocketSummary,
  type TimeFormat
} from "../types";

/**
 * Opened from the pocket 3-dots menu ("Manage expenses") to inspect
 * and delete individual logged expenses.
 */
export class PocketExpensesModal extends Modal {
  private expenses: ExpenseEntry[];
  private busyPath: string | null = null;

  constructor(
    app: App,
    private readonly summary: PocketSummary,
    private readonly moneyFormat: MoneyFormatOptions,
    private readonly timeFormat: TimeFormat,
    private readonly onDeleteExpense: (filePath: string) => Promise<void>,
    private readonly categories: ReadonlyArray<ExpenseCategoryDef> = DEFAULT_EXPENSE_CATEGORIES
  ) {
    super(app);
    this.expenses = [...summary.expenses];
  }

  onOpen(): void {
    this.setTitle(`${this.summary.pocket.name} expenses`);
    this.containerEl.addClass("finplans-modal-container");
    this.modalEl.addClass("finplans-modal", "finplans-modal-wide");
    this.renderList();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private renderList(): void {
    const { contentEl } = this;
    contentEl.empty();

    let totalSpent = 0;
    for (const item of this.expenses) {
      totalSpent += item.amount;
    }
    const remaining = this.summary.pocket.amount - totalSpent;

    const metaRow = contentEl.createDiv({ cls: "finplans-modal-meta" });
    const metaInfo = metaRow.createDiv({ cls: "finplans-modal-meta-info" });
    metaInfo.createSpan({
      cls: remaining < 0 ? "finplans-modal-badge is-negative" : "finplans-modal-badge",
      text: `Remaining: ${formatMoney(remaining, this.moneyFormat)}`
    });
    metaInfo.createSpan({
      cls: "finplans-modal-submeta",
      text: `Spent ${formatMoney(totalSpent, this.moneyFormat)} of ${formatMoney(this.summary.pocket.amount, this.moneyFormat)}`
    });

    if (this.expenses.length === 0) {
      contentEl.createDiv({
        cls: "finplans-empty-state",
        text: "No expenses logged yet."
      });
      return;
    }

    const list = contentEl.createDiv({ cls: "finplans-entry-list" });
    for (const group of groupByLocalDay(this.expenses)) {
      list.createDiv({ cls: "finplans-day-heading", text: group.heading });
      for (const item of group.items) {
        this.renderRow(list, item);
      }
    }
  }

  private renderRow(list: HTMLElement, item: ExpenseEntry): void {
    const row = list.createDiv({ cls: "finplans-entry-row" });
    const info = row.createDiv({ cls: "finplans-entry-info" });

    const topRow = info.createDiv({ cls: "finplans-entry-top" });
    topRow.createSpan({
      cls: "finplans-entry-amount",
      text: formatMoney(item.amount, this.moneyFormat)
    });
    const resolvedCategory = resolveExpenseCategory(item, this.categories);
    topRow.createSpan({
      cls: "finplans-pill finplans-pill-category",
      text: resolvedCategory.label
    });

    const metaParts: string[] = [];
    if (item.note) {
      metaParts.push(item.note);
    }
    if (item.createdAt) {
      const time = formatLocalTime(item.createdAt, this.timeFormat);
      if (time) {
        metaParts.push(time);
      }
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
        "aria-label": "Delete expense"
      }
    });
    setIcon(delBtn, "trash-2");
    delBtn.disabled = this.busyPath === item.filePath;

    attachTwoTapConfirm(delBtn, () => {
      if (this.busyPath !== null) {
        return;
      }
      this.busyPath = item.filePath;
      delBtn.disabled = true;

      void (async () => {
        try {
          await this.onDeleteExpense(item.filePath);
          this.expenses = this.expenses.filter((e) => e.filePath !== item.filePath);
          this.busyPath = null;
          this.renderList();
        } catch (err) {
          this.busyPath = null;
          delBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to delete expense.";
          new Notice(message);
        }
      })();
    });
  }
}
