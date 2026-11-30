import { ItemView, Menu, Notice, type WorkspaceLeaf, setIcon } from "obsidian";
import {
  computeMonthSummary,
  createInitialPlanFromRecurring,
  formatMonthLabel,
  generateShortId,
  getCurrentMonthKey,
  orderPocketSummaries
} from "../logic/budget";
import { formatInputAmount, formatMoney, parseMoneyInput } from "../logic/money";
import { ConfirmDeleteModal } from "../modals/ConfirmDeleteModal";
import { IncomeActionModal } from "../modals/IncomeActionModal";
import { PocketActionModal } from "../modals/PocketActionModal";
import { PocketExpensesModal } from "../modals/PocketExpensesModal";
import { PocketFormModal } from "../modals/PocketFormModal";
import { attachMoneyShorthand } from "../modals/moneyInput";
import type { VaultStore } from "../storage/vaultStore";
import type {
  FinPlansSettings,
  MinorUnits,
  MoneyFormatOptions,
  MonthBudgetSummary,
  MonthlyPlan,
  Pocket,
  PocketSummary
} from "../types";

export const VIEW_TYPE_FINPLANS = "finplans-view";

type ViewRoute =
  | { kind: "home" }
  | { kind: "recurring" }
  | { kind: "history-list" }
  | { kind: "history-month"; month: string };

interface SetupDraft {
  month: string;
  rootFolder: string;
  incomeInput: string;
  pockets: Array<{
    id: string;
    name: string;
    amountInput: string;
    isRecurring: boolean;
  }>;
}

/**
 * Main FinPlans ItemView hosting:
 * - Start-of-month setup (when current month's plan.md does not exist yet)
 * - Monthly Home workspace (3 summary cards + pocket list + add pocket)
 * - Recurring templates manager (sub-view)
 * - History month browser & editable past-month workspace (sub-views)
 */
export class FinPlansView extends ItemView {
  private route: ViewRoute = { kind: "home" };
  private setupDraft: SetupDraft | null = null;
  private renderGeneration = 0;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly store: VaultStore
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_FINPLANS;
  }

  getDisplayText(): string {
    return "FinPlans";
  }

  getIcon(): string {
    return "wallet";
  }

  async onOpen(): Promise<void> {
    await this.render();
  }

  async onClose(): Promise<void> {
    this.contentEl.empty();
  }

  async refresh(source: "external" | "settings" = "external"): Promise<void> {
    if (source === "external") {
      const activeEl = this.contentEl.doc.activeElement;
      if (
        activeEl !== null &&
        (activeEl.instanceOf(HTMLInputElement) || activeEl.instanceOf(HTMLTextAreaElement)) &&
        this.contentEl.contains(activeEl)
      ) {
        return;
      }
      if (
        this.route.kind === "home" &&
        this.setupDraft !== null &&
        !this.store.hasMonthPlan(getCurrentMonthKey())
      ) {
        return;
      }
    }
    await this.render();
  }

  private async render(): Promise<void> {
    const gen = ++this.renderGeneration;
    const container = this.contentEl;
    container.addClass("finplans-container");

    const currentMonth = getCurrentMonthKey();

    if (this.route.kind === "home") {
      const { plan, expenses } = await this.store.loadMonthData(currentMonth);
      if (gen !== this.renderGeneration) {
        return;
      }

      if (!plan) {
        await this.renderMonthSetup(container, currentMonth, gen);
        return;
      }

      this.setupDraft = null;
      const summary = computeMonthSummary(plan, expenses);
      this.renderMonthWorkspace(container, plan, summary, false);
      return;
    }

    if (this.route.kind === "recurring") {
      await this.renderRecurringView(container, gen);
      return;
    }

    if (this.route.kind === "history-list") {
      await this.renderHistoryListView(container, currentMonth, gen);
      return;
    }

    if (this.route.kind === "history-month") {
      const targetMonth = this.route.month;
      const { plan, expenses } = await this.store.loadMonthData(targetMonth);
      if (gen !== this.renderGeneration) {
        return;
      }
      if (!plan) {
        this.route = { kind: "history-list" };
        await this.renderHistoryListView(container, currentMonth, gen);
        return;
      }
      const summary = computeMonthSummary(plan, expenses);
      this.renderMonthWorkspace(container, plan, summary, true);
    }
  }

  private async renderMonthSetup(
    container: HTMLElement,
    month: string,
    gen: number
  ): Promise<void> {
    const rootFolder = this.store.getRootPath();
    if (
      !this.setupDraft ||
      this.setupDraft.month !== month ||
      this.setupDraft.rootFolder !== rootFolder
    ) {
      const recurring = await this.store.loadRecurring();
      if (gen !== this.renderGeneration) {
        return;
      }
      const initial = createInitialPlanFromRecurring(month, recurring);
      this.setupDraft = {
        month,
        rootFolder,
        incomeInput: initial.baseIncome > 0 ? formatInputAmount(initial.baseIncome) : "",
        pockets: initial.pockets.map((p) => ({
          id: p.id,
          name: p.name,
          amountInput: formatInputAmount(p.amount),
          isRecurring: p.isRecurring
        }))
      };
    }

    const draft = this.setupDraft;
    const exactFormat = this.store.getMoneyFormatOptions(false);
    const sym = exactFormat.currencySymbol;

    container.empty();
    const root = container.createDiv({ cls: "finplans-root" });

    // Top bar with Recurring + History icons
    const topBar = root.createDiv({ cls: "finplans-topbar" });
    const titleGroup = topBar.createDiv({ cls: "finplans-title-group" });
    titleGroup.createEl("h2", {
      cls: "finplans-month-title",
      text: `Set up ${formatMonthLabel(month)}`
    });
    titleGroup.createDiv({
      cls: "finplans-subtitle",
      text: "Fresh month with zero rollover"
    });
    this.renderHeaderNavIcons(topBar, () => {
      void this.refreshSetupDraftFromRecurring(draft);
    });

    const card = root.createDiv({ cls: "finplans-setup-card" });

    // Expected income input
    const incomeField = card.createDiv({ cls: "finplans-field" });
    incomeField.createEl("label", {
      cls: "finplans-label",
      text: `Expected income (${sym})`,
      attr: { for: "finplans-setup-income" }
    });
    const incomeEl = incomeField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-setup-income",
        type: "text",
        inputmode: "decimal",
        placeholder: "0"
      }
    });
    incomeEl.value = draft.incomeInput;

    // Live unallocated preview
    const previewBanner = card.createDiv({ cls: "finplans-setup-preview" });
    const updatePreview = (): void => {
      const incomeMinor = parseMoneyInput(draft.incomeInput, {
        allowZero: true,
        currencySymbol: sym
      }) ?? 0;
      let allocated: MinorUnits = 0;
      for (const p of draft.pockets) {
        allocated += parseMoneyInput(p.amountInput, {
          allowZero: true,
          currencySymbol: sym
        }) ?? 0;
      }
      const unallocated = incomeMinor - allocated;
      previewBanner.empty();
      previewBanner.createSpan({
        cls: "finplans-setup-preview-label",
        text: "Unallocated preview"
      });
      previewBanner.createSpan({
        cls: unallocated < 0
          ? "finplans-setup-preview-value is-negative"
          : "finplans-setup-preview-value",
        text: formatMoney(unallocated, exactFormat)
      });
    };

    attachMoneyShorthand(incomeEl, sym, () => {
      draft.incomeInput = incomeEl.value;
      updatePreview();
    });

    // Draft pockets section
    const pocketsHeader = card.createDiv({ cls: "finplans-setup-pockets-header" });
    pocketsHeader.createSpan({
      cls: "finplans-label",
      text: "Expense pockets"
    });

    const addOneOffBtn = pocketsHeader.createEl("button", {
      cls: "finplans-text-btn",
      text: "+ Add one-off pocket",
      attr: { type: "button" }
    });
    addOneOffBtn.addEventListener("click", () => {
      new PocketFormModal(this.app, sym, {
        mode: "add-month-pocket",
        title: "Add one-off pocket",
        allowRecurringToggle: false,
        onSubmit: async (name, amount) => {
          draft.pockets.push({
            id: generateShortId("pkt"),
            name,
            amountInput: formatInputAmount(amount),
            isRecurring: false
          });
          await this.render();
        }
      }).open();
    });

    const pocketList = card.createDiv({ cls: "finplans-setup-list" });
    if (draft.pockets.length === 0) {
      pocketList.createDiv({
        cls: "finplans-empty-state",
        text: "No pockets yet. Add a pocket or configure recurring templates."
      });
    } else {
      for (let idx = 0; idx < draft.pockets.length; idx++) {
        const item = draft.pockets[idx];
        if (!item) {
          continue;
        }
        const row = pocketList.createDiv({ cls: "finplans-setup-row" });

        const info = row.createDiv({ cls: "finplans-setup-row-info" });
        info.createSpan({ cls: "finplans-setup-row-name", text: item.name });
        if (item.isRecurring) {
          info.createSpan({ cls: "finplans-pill", text: "Recurring" });
        }

        const controls = row.createDiv({ cls: "finplans-setup-row-controls" });
        const amtInput = controls.createEl("input", {
          cls: "finplans-input finplans-input-compact",
          attr: {
            type: "text",
            inputmode: "decimal",
            "aria-label": `${item.name} amount`,
            placeholder: "0"
          }
        });
        amtInput.value = item.amountInput;
        attachMoneyShorthand(amtInput, sym, () => {
          item.amountInput = amtInput.value;
          updatePreview();
        });

        const removeBtn = controls.createEl("button", {
          cls: "finplans-icon-btn",
          attr: {
            type: "button",
            "aria-label": `Remove ${item.name} from this month`
          }
        });
        setIcon(removeBtn, "x");
        removeBtn.addEventListener("click", () => {
          draft.pockets.splice(idx, 1);
          void this.render();
        });
      }
    }

    updatePreview();

    const errorEl = card.createDiv({ cls: "finplans-form-error" });

    const startBtn = card.createEl("button", {
      cls: "mod-cta finplans-btn-primary",
      text: "Start month",
      attr: { type: "button" }
    });

    startBtn.addEventListener("click", () => {
      const incomeMinor = parseMoneyInput(draft.incomeInput || "0", {
        allowZero: true,
        currencySymbol: sym
      });
      if (incomeMinor === null) {
        errorEl.setText("Enter a valid non-negative expected income.");
        incomeEl.focus();
        return;
      }

      const pockets: Pocket[] = [];
      for (const item of draft.pockets) {
        const amt = parseMoneyInput(item.amountInput || "0", {
          allowZero: true,
          currencySymbol: sym
        });
        if (amt === null) {
          errorEl.setText(`Enter a valid amount for "${item.name}".`);
          return;
        }
        pockets.push({
          id: item.id,
          name: item.name,
          amount: amt,
          isRecurring: item.isRecurring
        });
      }

      startBtn.disabled = true;
      errorEl.setText("");

      void (async () => {
        try {
          const newPlan: MonthlyPlan = {
            month,
            baseIncome: incomeMinor,
            extraIncomes: [],
            pockets
          };
          await this.store.saveMonthPlan(newPlan);
          this.setupDraft = null;
          await this.render();
        } catch (err) {
          startBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to save monthly plan.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });
  }

  private renderHeaderNavIcons(
    topBar: HTMLElement,
    onRefreshTemplate?: () => void
  ): void {
    const navGroup = topBar.createDiv({ cls: "finplans-nav-icons" });

    const recurringBtn = navGroup.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": "Recurring templates"
      }
    });
    setIcon(recurringBtn, "repeat");
    recurringBtn.addEventListener("click", () => {
      this.route = { kind: "recurring" };
      void this.render();
    });

    const historyBtn = navGroup.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": "History"
      }
    });
    setIcon(historyBtn, "history");
    historyBtn.addEventListener("click", () => {
      this.route = { kind: "history-list" };
      void this.render();
    });

    if (onRefreshTemplate) {
      const moreBtn = navGroup.createEl("button", {
        cls: "finplans-icon-btn",
        attr: {
          type: "button",
          "aria-label": "Month options"
        }
      });
      setIcon(moreBtn, "more-vertical");
      moreBtn.addEventListener("click", (evt) => {
        this.openMonthMenu(evt, onRefreshTemplate);
      });
    }
  }

  private openMonthMenu(evt: MouseEvent, onRefreshTemplate: () => void): void {
    const menu = new Menu();
    menu.addItem((item) => {
      item
        .setTitle("Refresh template")
        .setIcon("refresh-cw")
        .onClick(onRefreshTemplate);
    });
    menu.showAtMouseEvent(evt);
  }

  private async refreshSetupDraftFromRecurring(draft: SetupDraft): Promise<void> {
    try {
      const recurring = await this.store.loadRecurring();
      const existingIds = new Set(draft.pockets.map((p) => p.id));
      const missing = recurring.pockets.filter((t) => !existingIds.has(t.id));

      for (const template of missing) {
        draft.pockets.push({
          id: template.id,
          name: template.name,
          amountInput: formatInputAmount(template.amount),
          isRecurring: true
        });
      }

      if (missing.length === 0) {
        new Notice("All recurring pockets are already in this month.");
        return;
      }

      new Notice(
        missing.length === 1
          ? "Added 1 recurring pocket."
          : `Added ${missing.length} recurring pockets.`
      );
      await this.render();
    } catch (err) {
      new Notice(err instanceof Error ? err.message : "Failed to refresh template.");
    }
  }

  private async refreshMonthFromRecurring(month: string): Promise<void> {
    try {
      const { addedCount } = await this.store.refreshMonthFromRecurring(month);
      if (addedCount === 0) {
        new Notice("All recurring pockets are already in this month.");
        return;
      }
      new Notice(
        addedCount === 1
          ? "Added 1 recurring pocket."
          : `Added ${addedCount} recurring pockets.`
      );
      await this.render();
    } catch (err) {
      new Notice(err instanceof Error ? err.message : "Failed to refresh template.");
    }
  }

  private renderMonthWorkspace(
    container: HTMLElement,
    plan: MonthlyPlan,
    summary: MonthBudgetSummary,
    isPastMonth: boolean
  ): void {
    const settings = this.store.getCurrentSettings();
    const cardFormat = this.store.getMoneyFormatOptions(true);
    const exactFormat = this.store.getMoneyFormatOptions(false);
    const sym = exactFormat.currencySymbol;
    container.empty();

    const root = container.createDiv({ cls: "finplans-root" });

    if (isPastMonth) {
      const banner = root.createDiv({ cls: "finplans-past-banner" });
      banner.createSpan({
        cls: "finplans-past-banner-text",
        text: `Viewing past month: ${formatMonthLabel(plan.month)}`
      });
      const bannerActions = banner.createDiv({ cls: "finplans-past-banner-actions" });

      const backHistoryBtn = bannerActions.createEl("button", {
        cls: "finplans-chip-btn",
        text: "Back to history",
        attr: { type: "button" }
      });
      backHistoryBtn.addEventListener("click", () => {
        this.route = { kind: "history-list" };
        void this.render();
      });

      const currentBtn = bannerActions.createEl("button", {
        cls: "finplans-chip-btn",
        text: "Current month",
        attr: { type: "button" }
      });
      currentBtn.addEventListener("click", () => {
        this.route = { kind: "home" };
        void this.render();
      });

      const topBar = root.createDiv({ cls: "finplans-topbar" });
      topBar.createEl("h2", {
        cls: "finplans-month-title",
        text: formatMonthLabel(plan.month)
      });
      const navGroup = topBar.createDiv({ cls: "finplans-nav-icons" });
      const moreBtn = navGroup.createEl("button", {
        cls: "finplans-icon-btn",
        attr: {
          type: "button",
          "aria-label": "Month options"
        }
      });
      setIcon(moreBtn, "more-vertical");
      moreBtn.addEventListener("click", (evt) => {
        this.openMonthMenu(evt, () => {
          void this.refreshMonthFromRecurring(plan.month);
        });
      });
    } else {
      const topBar = root.createDiv({ cls: "finplans-topbar" });
      topBar.createEl("h2", {
        cls: "finplans-month-title",
        text: formatMonthLabel(plan.month)
      });
      this.renderHeaderNavIcons(topBar, () => {
        void this.refreshMonthFromRecurring(plan.month);
      });
    }

    // Summary header: Income (tappable) | Unallocated | Total remaining
    const summaryGrid = root.createDiv({ cls: "finplans-summary-grid" });

    const incomeCard = summaryGrid.createEl("button", {
      cls: "finplans-summary-card finplans-summary-card-interactive",
      attr: {
        type: "button",
        "aria-label": "Manage monthly income"
      }
    });
    const incomeTop = incomeCard.createDiv({ cls: "finplans-summary-label-row" });
    incomeTop.createSpan({ cls: "finplans-summary-label", text: "Income" });
    const incomeIcon = incomeTop.createSpan({ cls: "finplans-summary-edit-icon" });
    setIcon(incomeIcon, "plus-circle");
    incomeCard.createDiv({
      cls: "finplans-summary-value",
      text: formatMoney(summary.totalIncome, cardFormat)
    });
    incomeCard.addEventListener("click", () => {
      new IncomeActionModal(this.app, plan, exactFormat, settings.timeFormat, {
        onAddIncome: async (amount, note) => {
          const updated = await this.store.addExtraIncome(plan.month, amount, note);
          await this.render();
          return updated;
        },
        onChangeBaseIncome: async (newBase) => {
          const updated = await this.store.updateBaseIncome(plan.month, newBase);
          await this.render();
          return updated;
        },
        onDeleteExtraIncome: async (extraId) => {
          const updated = await this.store.deleteExtraIncome(plan.month, extraId);
          await this.render();
          return updated;
        }
      }).open();
    });

    const unallocatedCard = summaryGrid.createDiv({ cls: "finplans-summary-card" });
    unallocatedCard.createDiv({ cls: "finplans-summary-label", text: "Unallocated" });
    unallocatedCard.createDiv({
      cls: summary.unallocated < 0
        ? "finplans-summary-value is-negative"
        : "finplans-summary-value",
      text: formatMoney(summary.unallocated, cardFormat)
    });

    const remainingCard = summaryGrid.createDiv({ cls: "finplans-summary-card" });
    remainingCard.createDiv({ cls: "finplans-summary-label", text: "Total remaining" });
    remainingCard.createDiv({
      cls: summary.totalRemaining < 0
        ? "finplans-summary-value is-negative"
        : "finplans-summary-value",
      text: formatMoney(summary.totalRemaining, cardFormat)
    });

    // Expense pockets list
    const pocketsContainer = root.createDiv({ cls: "finplans-pocket-list" });
    if (summary.pockets.length === 0) {
      pocketsContainer.createDiv({
        cls: "finplans-empty-state",
        text: "No pockets yet. Add your first expense pocket below."
      });
    } else {
      const orderedPockets = settings.fadeEmptyPockets
        ? orderPocketSummaries(summary.pockets)
        : summary.pockets;
      for (const pocketSummary of orderedPockets) {
        this.renderPocketCard(
          pocketsContainer,
          plan.month,
          pocketSummary,
          cardFormat,
          exactFormat,
          settings,
          isPastMonth
        );
      }
    }

    // Bottom "+ Add pocket" button
    const footer = root.createDiv({ cls: "finplans-footer-actions" });
    const addPocketBtn = footer.createEl("button", {
      cls: "mod-cta finplans-btn-primary",
      text: "+ Add pocket",
      attr: { type: "button" }
    });
    addPocketBtn.addEventListener("click", () => {
      new PocketFormModal(this.app, sym, {
        mode: "add-month-pocket",
        title: "Add pocket",
        allowRecurringToggle: !isPastMonth,
        onSubmit: async (name, amount, makeRecurring) => {
          await this.store.addPocket(plan.month, name, amount, makeRecurring);
          await this.render();
        }
      }).open();
    });
  }

  private renderPocketCard(
    listEl: HTMLElement,
    month: string,
    summary: PocketSummary,
    cardFormat: MoneyFormatOptions,
    exactFormat: MoneyFormatOptions,
    settings: FinPlansSettings,
    isPastMonth: boolean
  ): void {
    const isDepleted = settings.fadeEmptyPockets && summary.remaining === 0;
    const card = listEl.createDiv({
      cls: isDepleted ? "finplans-pocket-card is-depleted" : "finplans-pocket-card",
      attr: {
        role: "button",
        tabindex: "0",
        "aria-label": `${summary.pocket.name}, remaining ${formatMoney(summary.remaining, cardFormat)}`
      }
    });

    const openPrimaryModal = (): void => {
      new PocketActionModal(this.app, summary, exactFormat, {
        onAddExpense: async (amount, note) => {
          await this.store.addExpense(month, summary.pocket, amount, note);
          await this.render();
        },
        onChangeSize: async (newAmount) => {
          await this.store.updatePocketSize(month, summary.pocket.id, newAmount);
          await this.render();
        }
      }).open();
    };

    card.addEventListener("click", openPrimaryModal);
    card.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.preventDefault();
        openPrimaryModal();
      }
    });

    // Top row: Name (+ subtle recurring badge) on left, 3-dots menu button on right
    const topRow = card.createDiv({ cls: "finplans-pocket-top" });
    const nameWrap = topRow.createDiv({ cls: "finplans-pocket-name-wrap" });
    nameWrap.createSpan({ cls: "finplans-pocket-name", text: summary.pocket.name });
    if (summary.pocket.isRecurring) {
      nameWrap.createSpan({ cls: "finplans-pill", text: "Recurring" });
    }

    const menuBtn = topRow.createEl("button", {
      cls: "finplans-icon-btn finplans-pocket-menu-btn",
      attr: {
        type: "button",
        "aria-label": `Options for ${summary.pocket.name}`
      }
    });
    setIcon(menuBtn, "more-vertical");

    menuBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      this.openPocketContextMenu(evt, month, summary, exactFormat, settings, isPastMonth);
    });
    menuBtn.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.stopPropagation();
      }
    });

    // Middle row: Large remaining balance
    card.createDiv({
      cls: summary.remaining < 0
        ? "finplans-pocket-remaining is-negative"
        : "finplans-pocket-remaining",
      text: formatMoney(summary.remaining, cardFormat)
    });

    // Bottom row: Subtle spent / size label + optional native progress indicator
    const bottomRow = card.createDiv({ cls: "finplans-pocket-bottom" });
    bottomRow.createDiv({
      cls: "finplans-pocket-subtext",
      text: `Spent ${formatMoney(summary.spent, cardFormat)} of ${formatMoney(summary.pocket.amount, cardFormat)}`
    });

    if (settings.showProgressBars) {
      const pct = summary.pocket.amount > 0
        ? Math.min(100, Math.round((summary.spent / summary.pocket.amount) * 100))
        : summary.spent > 0
          ? 100
          : 0;

      const isOverspent = summary.spent > summary.pocket.amount;
      bottomRow.createEl("progress", {
        cls: isOverspent ? "finplans-progress is-overspent" : "finplans-progress",
        attr: {
          max: "100",
          value: String(Math.max(0, pct))
        }
      });
    }
  }

  private openPocketContextMenu(
    evt: MouseEvent,
    month: string,
    summary: PocketSummary,
    exactFormat: MoneyFormatOptions,
    settings: FinPlansSettings,
    isPastMonth: boolean
  ): void {
    const sym = exactFormat.currencySymbol;
    const menu = new Menu();

    menu.addItem((item) => {
      item
        .setTitle("Edit pocket name")
        .setIcon("pencil")
        .onClick(() => {
          new PocketFormModal(this.app, sym, {
            mode: "rename-pocket",
            title: "Edit pocket name",
            initialName: summary.pocket.name,
            onSubmit: async (newName) => {
              await this.store.renamePocket(month, summary.pocket.id, newName);
              await this.render();
            }
          }).open();
        });
    });

    menu.addItem((item) => {
      item
        .setTitle("Manage expenses")
        .setIcon("list")
        .onClick(() => {
          new PocketExpensesModal(
            this.app,
            summary,
            exactFormat,
            settings.timeFormat,
            async (filePath) => {
              await this.store.deleteExpense(filePath);
              await this.render();
            }
          ).open();
        });
    });

    if (!isPastMonth) {
      menu.addItem((item) => {
        item
          .setTitle(summary.pocket.isRecurring ? "Remove from recurring" : "Make recurring")
          .setIcon("repeat")
          .onClick(() => {
            void (async () => {
              try {
                const res = await this.store.togglePocketRecurring(month, summary.pocket.id);
                new Notice(
                  res.isRecurring
                    ? `"${summary.pocket.name}" added to recurring templates.`
                    : `"${summary.pocket.name}" removed from recurring templates.`
                );
                await this.render();
              } catch (err) {
                const msg = err instanceof Error ? err.message : "Failed to update template.";
                new Notice(msg);
              }
            })();
          });
      });
    }

    menu.addSeparator();

    menu.addItem((item) => {
      item
        .setTitle("Delete pocket")
        .setIcon("trash-2")
        .setWarning(true)
        .onClick(() => {
          const count = summary.expenseCount;
          const expenseSuffix = count === 1 ? "1 logged expense" : `${count} logged expenses`;
          const msg = count > 0
            ? `Delete "${summary.pocket.name}"? This will also move ${expenseSuffix} to trash.`
            : `Delete "${summary.pocket.name}" from ${formatMonthLabel(month)}?`;

          new ConfirmDeleteModal(this.app, {
            title: "Delete pocket",
            message: msg,
            confirmLabel: "Delete pocket",
            onConfirm: async () => {
              await this.store.deletePocket(month, summary.pocket.id);
              await this.render();
            }
          }).open();
        });
    });

    menu.showAtMouseEvent(evt);
  }

  private async renderRecurringView(container: HTMLElement, gen: number): Promise<void> {
    const recurring = await this.store.loadRecurring();
    if (gen !== this.renderGeneration) {
      return;
    }

    const exactFormat = this.store.getMoneyFormatOptions(false);
    const sym = exactFormat.currencySymbol;
    container.empty();
    const root = container.createDiv({ cls: "finplans-root" });

    const topBar = root.createDiv({ cls: "finplans-topbar" });
    const backWrap = topBar.createDiv({ cls: "finplans-back-header" });
    const backBtn = backWrap.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": "Back to home"
      }
    });
    setIcon(backBtn, "arrow-left");
    backBtn.addEventListener("click", () => {
      this.route = { kind: "home" };
      void this.render();
    });
    backWrap.createEl("h2", {
      cls: "finplans-month-title",
      text: "Recurring templates"
    });

    root.createDiv({
      cls: "finplans-subtitle",
      text: "Changes apply to future months only."
    });

    // Default monthly income card
    const incomeCard = root.createDiv({ cls: "finplans-setup-card" });
    const incomeForm = incomeCard.createEl("form", { cls: "finplans-inline-form" });
    const incomeField = incomeForm.createDiv({ cls: "finplans-field finplans-field-grow" });
    incomeField.createEl("label", {
      cls: "finplans-label",
      text: `Default monthly income (${sym})`,
      attr: { for: "finplans-recurring-income" }
    });
    const incomeInput = incomeField.createEl("input", {
      cls: "finplans-input",
      attr: {
        id: "finplans-recurring-income",
        type: "text",
        inputmode: "decimal",
        placeholder: "0"
      }
    });
    incomeInput.value = recurring.defaultIncome > 0
      ? formatInputAmount(recurring.defaultIncome)
      : "";
    attachMoneyShorthand(incomeInput, sym);

    const saveIncomeBtn = incomeForm.createEl("button", {
      cls: "mod-cta finplans-btn-compact",
      text: "Save",
      attr: { type: "submit" }
    });
    incomeForm.addEventListener("submit", (evt) => {
      evt.preventDefault();
      const parsed = parseMoneyInput(incomeInput.value || "0", {
        allowZero: true,
        currencySymbol: sym
      });
      if (parsed === null) {
        new Notice("Enter a valid non-negative income.");
        incomeInput.focus();
        return;
      }
      saveIncomeBtn.disabled = true;
      void (async () => {
        try {
          await this.store.updateDefaultIncome(parsed);
          new Notice("Default monthly income saved.");
          await this.render();
        } catch (err) {
          saveIncomeBtn.disabled = false;
          new Notice(err instanceof Error ? err.message : "Failed to save default income.");
        }
      })();
    });

    // Recurring templates list
    const list = root.createDiv({ cls: "finplans-pocket-list" });
    if (recurring.pockets.length === 0) {
      list.createDiv({
        cls: "finplans-empty-state",
        text: "No recurring pocket templates yet."
      });
    } else {
      for (const template of recurring.pockets) {
        const row = list.createDiv({
          cls: "finplans-template-row",
          attr: {
            role: "button",
            tabindex: "0"
          }
        });
        const openEdit = (): void => {
          new PocketFormModal(this.app, sym, {
            mode: "recurring-pocket",
            title: "Edit recurring template",
            initialName: template.name,
            initialAmount: template.amount,
            submitLabel: "Save template",
            onSubmit: async (name, amount) => {
              await this.store.updateRecurringPocket(template.id, name, amount);
              await this.render();
            }
          }).open();
        };

        row.addEventListener("click", openEdit);
        row.addEventListener("keydown", (evt) => {
          if (evt.key === "Enter" || evt.key === " ") {
            evt.preventDefault();
            openEdit();
          }
        });

        const info = row.createDiv({ cls: "finplans-entry-info" });
        info.createSpan({ cls: "finplans-pocket-name", text: template.name });
        info.createSpan({
          cls: "finplans-entry-meta",
          text: formatMoney(template.amount, exactFormat)
        });

        const delBtn = row.createEl("button", {
          cls: "finplans-icon-btn finplans-danger-icon",
          attr: {
            type: "button",
            "aria-label": `Delete ${template.name} template`
          }
        });
        setIcon(delBtn, "trash-2");
        delBtn.addEventListener("click", (evt) => {
          evt.stopPropagation();
          new ConfirmDeleteModal(this.app, {
            title: "Delete recurring template",
            message: `Remove "${template.name}" from future months? Existing months will not change.`,
            confirmLabel: "Delete template",
            onConfirm: async () => {
              await this.store.deleteRecurringPocket(template.id);
              await this.render();
            }
          }).open();
        });
      }
    }

    const footer = root.createDiv({ cls: "finplans-footer-actions" });
    const addBtn = footer.createEl("button", {
      cls: "mod-cta finplans-btn-primary",
      text: "+ Add recurring pocket",
      attr: { type: "button" }
    });
    addBtn.addEventListener("click", () => {
      new PocketFormModal(this.app, sym, {
        mode: "recurring-pocket",
        title: "Add recurring pocket",
        submitLabel: "Add template",
        onSubmit: async (name, amount) => {
          await this.store.addRecurringPocket(name, amount);
          await this.render();
        }
      }).open();
    });
  }

  private async renderHistoryListView(
    container: HTMLElement,
    currentMonth: string,
    gen: number
  ): Promise<void> {
    const allMonths = this.store.listAvailableMonths();
    const pastMonths = allMonths.filter((m) => m !== currentMonth);

    const summaries: MonthBudgetSummary[] = [];
    for (const month of pastMonths) {
      const { plan, expenses } = await this.store.loadMonthData(month);
      if (gen !== this.renderGeneration) {
        return;
      }
      if (plan) {
        summaries.push(computeMonthSummary(plan, expenses));
      }
    }

    const cardFormat = this.store.getMoneyFormatOptions(true);
    container.empty();
    const root = container.createDiv({ cls: "finplans-root" });

    const topBar = root.createDiv({ cls: "finplans-topbar" });
    const backWrap = topBar.createDiv({ cls: "finplans-back-header" });
    const backBtn = backWrap.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": "Back to home"
      }
    });
    setIcon(backBtn, "arrow-left");
    backBtn.addEventListener("click", () => {
      this.route = { kind: "home" };
      void this.render();
    });
    backWrap.createEl("h2", {
      cls: "finplans-month-title",
      text: "History"
    });

    const list = root.createDiv({ cls: "finplans-pocket-list" });
    if (summaries.length === 0) {
      list.createDiv({
        cls: "finplans-empty-state",
        text: "No past months recorded yet."
      });
      return;
    }

    for (const summary of summaries) {
      const card = list.createEl("button", {
        cls: "finplans-history-card",
        attr: { type: "button" }
      });

      const left = card.createDiv({ cls: "finplans-history-left" });
      left.createDiv({
        cls: "finplans-pocket-name",
        text: formatMonthLabel(summary.month)
      });
      left.createDiv({
        cls: "finplans-entry-meta",
        text: `Income ${formatMoney(summary.totalIncome, cardFormat)} · Spent ${formatMoney(summary.totalSpent, cardFormat)}`
      });

      const right = card.createDiv({ cls: "finplans-history-right" });
      right.createSpan({
        cls: summary.totalRemaining < 0
          ? "finplans-history-remaining is-negative"
          : "finplans-history-remaining",
        text: formatMoney(summary.totalRemaining, cardFormat)
      });

      card.addEventListener("click", () => {
        this.route = { kind: "history-month", month: summary.month };
        void this.render();
      });
    }
  }
}
