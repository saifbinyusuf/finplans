import { type App, Modal, Notice, setIcon } from "obsidian";
import { formatLocalTime, formatMonthLabel, groupByLocalDay } from "../logic/budget";
import { getFundTransactionDelta, resolveFundDisplayName } from "../logic/funds";
import { formatMoney } from "../logic/money";
import type {
  Fund,
  FundSummary,
  FundTransaction,
  MinorUnits,
  MoneyFormatOptions,
  TimeFormat
} from "../types";
import { attachTwoTapConfirm } from "./confirmTap";

/**
 * Opened from a fund's 3-dots menu ("Manage history") to inspect
 * and delete individual deposits, withdrawals, and transfers.
 */
export class FundHistoryModal extends Modal {
  private transactions: FundTransaction[];
  private busyPath: string | null = null;

  constructor(
    app: App,
    private readonly summary: FundSummary,
    private readonly fundsById: Map<string, Fund>,
    private readonly moneyFormat: MoneyFormatOptions,
    private readonly timeFormat: TimeFormat,
    private readonly onDeleteTransaction: (filePath: string) => Promise<void>
  ) {
    super(app);
    this.transactions = [...summary.transactions];
  }

  onOpen(): void {
    this.setTitle(`${this.summary.fund.name} history`);
    this.containerEl.addClass("finplans-modal-container");
    this.modalEl.addClass("finplans-modal", "finplans-modal-wide");
    this.renderList();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private computeBalance(): MinorUnits {
    let balance: MinorUnits = 0;
    for (const tx of this.transactions) {
      balance += getFundTransactionDelta(tx, this.summary.fund.id);
    }
    return balance;
  }

  private describeTransaction(tx: FundTransaction): string {
    const fundId = this.summary.fund.id;
    switch (tx.type) {
      case "deposit":
        return "Deposit";
      case "withdraw":
        return "Withdrawal";
      case "month_to_fund":
        return tx.month ? `From ${formatMonthLabel(tx.month)}` : "From month";
      case "fund_to_month":
        return tx.month ? `To ${formatMonthLabel(tx.month)}` : "To month";
      case "fund_to_fund": {
        if (tx.toFundId === fundId) {
          const fromName = resolveFundDisplayName(tx.fromFundId, tx.fromFundName, this.fundsById);
          return `From ${fromName}`;
        }
        const toName = resolveFundDisplayName(tx.toFundId, tx.toFundName, this.fundsById);
        return `To ${toName}`;
      }
    }
  }

  private renderList(): void {
    const { contentEl } = this;
    contentEl.empty();

    const balance = this.computeBalance();
    const metaRow = contentEl.createDiv({ cls: "finplans-modal-meta" });
    const metaInfo = metaRow.createDiv({ cls: "finplans-modal-meta-info" });
    metaInfo.createSpan({
      cls: balance < 0 ? "finplans-modal-badge is-negative" : "finplans-modal-badge",
      text: `Balance: ${formatMoney(balance, this.moneyFormat)}`
    });
    if (this.summary.fund.target !== undefined && this.summary.fund.target > 0) {
      metaInfo.createSpan({
        cls: "finplans-modal-submeta",
        text: `Target: ${formatMoney(this.summary.fund.target, this.moneyFormat)}`
      });
    }

    if (this.transactions.length === 0) {
      contentEl.createDiv({
        cls: "finplans-empty-state",
        text: "No activity recorded yet."
      });
      return;
    }

    const list = contentEl.createDiv({ cls: "finplans-entry-list" });
    for (const group of groupByLocalDay(this.transactions)) {
      list.createDiv({ cls: "finplans-day-heading", text: group.heading });
      for (const tx of group.items) {
        this.renderRow(list, tx);
      }
    }
  }

  private renderRow(list: HTMLElement, tx: FundTransaction): void {
    const delta = getFundTransactionDelta(tx, this.summary.fund.id);
    const isPositive = delta >= 0;

    const row = list.createDiv({ cls: "finplans-entry-row" });
    const info = row.createDiv({ cls: "finplans-entry-info" });

    info.createSpan({
      cls: isPositive ? "finplans-entry-amount is-positive" : "finplans-entry-amount is-negative",
      text: `${isPositive ? "+" : "-"}${formatMoney(Math.abs(delta), this.moneyFormat)}`
    });

    const metaParts: string[] = [this.describeTransaction(tx)];
    if (tx.note) {
      metaParts.push(tx.note);
    }
    if (tx.createdAt) {
      const time = formatLocalTime(tx.createdAt, this.timeFormat);
      if (time) {
        metaParts.push(time);
      }
    }
    info.createSpan({
      cls: "finplans-entry-meta",
      text: metaParts.join(" · ")
    });

    const delBtn = row.createEl("button", {
      cls: "finplans-icon-btn finplans-danger-icon",
      attr: {
        type: "button",
        "aria-label": "Delete fund entry"
      }
    });
    setIcon(delBtn, "trash-2");
    delBtn.disabled = this.busyPath === tx.filePath;

    attachTwoTapConfirm(delBtn, () => {
      if (this.busyPath !== null) {
        return;
      }
      this.busyPath = tx.filePath;
      delBtn.disabled = true;

      void (async () => {
        try {
          await this.onDeleteTransaction(tx.filePath);
          this.transactions = this.transactions.filter((item) => item.filePath !== tx.filePath);
          this.busyPath = null;
          this.renderList();
        } catch (err) {
          this.busyPath = null;
          delBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to delete entry.";
          new Notice(message);
        }
      })();
    });
  }
}
