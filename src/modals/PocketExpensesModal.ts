import { type App, Modal, Notice, setIcon } from "obsidian";
import { isElement } from "../dom";
import { formatLocalTime, groupByLocalDay } from "../logic/budget";
import { resolveExpenseCategory } from "../logic/categories";
import { formatMoney } from "../logic/money";
import { ExpenseEditModal, type ExpenseEditUpdates } from "./ExpenseEditModal";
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
 * Opened from the pocket 3-dots menu ("Manage expenses") to inspect,
 * edit, and delete individual logged expenses.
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
    private readonly categories: ReadonlyArray<ExpenseCategoryDef> = DEFAULT_EXPENSE_CATEGORIES,
    private readonly allPockets: PocketSummary[] = [summary],
    private readonly onUpdateExpense?: (
      filePath: string,
      updates: ExpenseEditUpdates
    ) => Promise<ExpenseEntry>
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
    const editable = Boolean(this.onUpdateExpense);
    const row = list.createDiv({
      cls: editable ? "finplans-entry-row is-editable" : "finplans-entry-row",
      attr: editable
        ? {
            role: "button",
            tabindex: "0",
            "aria-label": `Edit ${formatMoney(item.amount, this.moneyFormat)} expense`
          }
        : undefined
    });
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

    if (this.onUpdateExpense) {
      const onUpdate = this.onUpdateExpense;
      const openEdit = (): void => {
        if (this.busyPath !== null) {
          return;
        }
        new ExpenseEditModal(
          this.app,
          item,
          this.allPockets,
          this.moneyFormat,
          this.timeFormat,
          this.categories,
          async (updates) => {
            const updated = await onUpdate(item.filePath, updates);
            if (updated.pocketId !== this.summary.pocket.id) {
              this.expenses = this.expenses.filter((e) => e.filePath !== item.filePath);
              new Notice(`Moved to "${updates.pocket.name}".`);
            } else {
              this.expenses = this.expenses.map((e) =>
                e.filePath === item.filePath ? updated : e
              );
            }
            this.renderList();
          }
        ).open();
      };
      const isInsideDelete = (target: EventTarget | null): boolean =>
        isElement(target) && target.closest(".finplans-danger-icon") !== null;

      row.addEventListener("click", (evt) => {
        if (isInsideDelete(evt.target)) {
          return;
        }
        openEdit();
      });
      row.addEventListener("keydown", (evt) => {
        if (isInsideDelete(evt.target)) {
          return;
        }
        if (evt.key === "Enter") {
          evt.preventDefault();
          openEdit();
        } else if (evt.key === " ") {
          evt.preventDefault();
        }
      });
      row.addEventListener("keyup", (evt) => {
        if (isInsideDelete(evt.target)) {
          return;
        }
        if (evt.key === " ") {
          openEdit();
        }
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
