import { ItemView, Menu, Notice, Platform, type WorkspaceLeaf, setIcon } from "obsidian";
import { ICON_FUNDS_CHEST } from "../icons";
import {
  MONTH_NAMES,
  buildMonthKey,
  classifyMonth,
  computeMonthSummary,
  createInitialPlanFromRecurring,
  formatLocalTime,
  formatMonthLabel,
  generateShortId,
  getAllMonthExpensesSorted,
  getCurrentMonthKey,
  getDefaultNewMonthKey,
  getExpenseCategoryLabel,
  groupByLocalDay,
  orderPocketSummaries,
  parseMonthKey,
  syncPlanRecurringFlags
} from "../logic/budget";
import { canDeleteFund, computeFundsSummary } from "../logic/funds";
import { formatInputAmount, formatMoney, parseMoneyInput } from "../logic/money";
import { ChangeMonthModal } from "../modals/ChangeMonthModal";
import { ConfirmDeleteModal } from "../modals/ConfirmDeleteModal";
import { FundActionModal } from "../modals/FundActionModal";
import { FundFormModal } from "../modals/FundFormModal";
import { FundHistoryModal } from "../modals/FundHistoryModal";
import { IncomeActionModal, type IncomeActionTab, type IncomeModalSnapshot } from "../modals/IncomeActionModal";
import { PocketActionModal } from "../modals/PocketActionModal";
import { PocketExpensesModal } from "../modals/PocketExpensesModal";
import { PocketFormModal } from "../modals/PocketFormModal";
import { attachTwoTapConfirm } from "../modals/confirmTap";
import { attachMoneyShorthand } from "../modals/moneyInput";
import type { VaultStore } from "../storage/vaultStore";
import type {
  FinPlansSettings,
  Fund,
  FundSummary,
  FundsConfig,
  MinorUnits,
  MoneyFormatOptions,
  MonthBudgetSummary,
  MonthlyPlan,
  Pocket,
  PocketSummary
} from "../types";

export const VIEW_TYPE_FINPLANS = "finplans-view";

type ReturnRoute = { kind: "home" } | { kind: "month"; month: string };

type ViewRoute =
  | { kind: "home" }
  | { kind: "setup"; initialMonth?: string; fromMonths?: boolean }
  | { kind: "recurring"; returnTo?: ReturnRoute }
  | { kind: "funds"; returnTo?: ReturnRoute }
  | { kind: "expenses"; month: string; returnTo: ReturnRoute }
  | { kind: "months-list" }
  | { kind: "month"; month: string };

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
 * - Start-of-month / Plan-month setup (with selectable Month + Year & duplicate guard)
 * - Monthly workspace (summary cards, pocket cards, ⋮ month/pocket menus, FAB)
 * - Recurring templates manager (sub-view with FAB)
 * - View months browser (Upcoming / Current / Past outcomes + FAB to plan a month)
 */
export class FinPlansView extends ItemView {
  private route: ViewRoute = { kind: "home" };
  private setupDraft: SetupDraft | null = null;
  private renderGeneration = 0;
  private lastRouteKey = "";
  private savedScrollTop = 0;
  private pendingHighlightPocketId: string | null = null;
  private pendingHighlightFundId: string | null = null;
  private selectedExpensesPocketId: string | null = null;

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
        (activeEl.instanceOf(HTMLInputElement) ||
          activeEl.instanceOf(HTMLTextAreaElement) ||
          activeEl.instanceOf(HTMLSelectElement)) &&
        this.contentEl.contains(activeEl)
      ) {
        return;
      }
      if (
        (this.route.kind === "home" &&
          this.setupDraft !== null &&
          !this.store.hasMonthPlan(getCurrentMonthKey())) ||
        (this.route.kind === "setup" && this.setupDraft !== null)
      ) {
        return;
      }
    }
    await this.render();
  }

  private routeKey(): string {
    const r = this.route;
    if (r.kind === "month") {
      return `month:${r.month}`;
    }
    if (r.kind === "expenses") {
      return `expenses:${r.month}`;
    }
    return r.kind;
  }

  private createViewShell(container: HTMLElement, extraRootClass?: string): HTMLElement {
    const key = this.routeKey();
    const oldScroll = container.querySelector(".finplans-scroll");
    this.savedScrollTop =
      oldScroll !== null && oldScroll.instanceOf(HTMLElement) && key === this.lastRouteKey
        ? oldScroll.scrollTop
        : 0;
    this.lastRouteKey = key;
    container.empty();
    const scroll = container.createDiv({ cls: "finplans-scroll" });
    const rootCls = extraRootClass ? `finplans-root ${extraRootClass}` : "finplans-root";
    return scroll.createDiv({ cls: rootCls });
  }

  private renderFab(container: HTMLElement, ariaLabel: string, onClick: () => void): void {
    const fab = container.createEl("button", {
      cls: "finplans-fab mod-cta",
      attr: {
        type: "button",
        "aria-label": ariaLabel
      }
    });
    setIcon(fab, "plus");
    fab.addEventListener("click", onClick);
  }

  private async render(): Promise<void> {
    const gen = ++this.renderGeneration;
    await this.renderRoute(gen);
    if (gen !== this.renderGeneration) {
      return;
    }
    const scroll = this.contentEl.querySelector(".finplans-scroll");
    if (scroll !== null && scroll.instanceOf(HTMLElement)) {
      scroll.scrollTop = this.savedScrollTop;
    }
  }

  private async renderRoute(gen: number): Promise<void> {
    const container = this.contentEl;
    container.addClass("finplans-container");

    const currentMonth = getCurrentMonthKey();

    if (this.route.kind === "home") {
      const [{ plan, expenses }, recurring, fundsData] = await Promise.all([
        this.store.loadMonthData(currentMonth),
        this.store.loadRecurring(),
        this.store.loadFundsData()
      ]);
      if (gen !== this.renderGeneration) {
        return;
      }

      if (!plan) {
        await this.renderMonthSetup(container, currentMonth, false, gen);
        return;
      }

      this.setupDraft = null;
      const effectivePlan = syncPlanRecurringFlags(plan, recurring).plan;
      const summary = computeMonthSummary(effectivePlan, expenses, fundsData.transactions);
      const fundsOverview = computeFundsSummary(fundsData.config, fundsData.transactions);
      this.renderMonthWorkspace(
        container,
        effectivePlan,
        summary,
        currentMonth,
        fundsData.config,
        fundsOverview.funds
      );
      return;
    }

    if (this.route.kind === "setup") {
      const existingMonths = this.store.listAvailableMonths();
      const targetMonth =
        this.route.initialMonth ?? getDefaultNewMonthKey(existingMonths, currentMonth);
      await this.renderMonthSetup(
        container,
        targetMonth,
        this.route.fromMonths ?? true,
        gen
      );
      return;
    }

    if (this.route.kind === "recurring") {
      await this.renderRecurringView(container, gen, this.route.returnTo);
      return;
    }

    if (this.route.kind === "funds") {
      await this.renderFundsView(container, gen, this.route.returnTo);
      return;
    }

    if (this.route.kind === "expenses") {
      await this.renderExpensesView(container, this.route.month, this.route.returnTo, gen);
      return;
    }

    if (this.route.kind === "months-list") {
      await this.renderMonthsListView(container, currentMonth, gen);
      return;
    }

    if (this.route.kind === "month") {
      const targetMonth = this.route.month;
      const isPast = classifyMonth(targetMonth, currentMonth) === "past";
      const [{ plan, expenses }, recurring, fundsData] = await Promise.all([
        this.store.loadMonthData(targetMonth),
        isPast ? Promise.resolve(null) : this.store.loadRecurring(),
        this.store.loadFundsData()
      ]);
      if (gen !== this.renderGeneration) {
        return;
      }
      if (!plan) {
        this.route = { kind: "months-list" };
        await this.renderMonthsListView(container, currentMonth, gen);
        return;
      }
      const effectivePlan = recurring ? syncPlanRecurringFlags(plan, recurring).plan : plan;
      const summary = computeMonthSummary(effectivePlan, expenses, fundsData.transactions);
      const fundsOverview = computeFundsSummary(fundsData.config, fundsData.transactions);
      this.renderMonthWorkspace(
        container,
        effectivePlan,
        summary,
        currentMonth,
        fundsData.config,
        fundsOverview.funds
      );
    }
  }

  private async renderMonthSetup(
    container: HTMLElement,
    defaultMonth: string,
    fromMonths: boolean,
    gen: number
  ): Promise<void> {
    const rootFolder = this.store.getRootPath();
    const recurring = await this.store.loadRecurring();
    if (gen !== this.renderGeneration) {
      return;
    }

    if (!this.setupDraft || this.setupDraft.rootFolder !== rootFolder) {
      const initial = createInitialPlanFromRecurring(defaultMonth, recurring);
      this.setupDraft = {
        month: defaultMonth,
        rootFolder,
        incomeInput: initial.baseIncome > 0 ? formatInputAmount(initial.baseIncome) : "",
        pockets: initial.pockets.map((p) => ({
          id: p.id,
          name: p.name,
          amountInput: formatInputAmount(p.amount),
          isRecurring: p.isRecurring
        }))
      };
    } else {
      const recurringIds = new Set(recurring.pockets.map((t) => t.id));
      for (const pocket of this.setupDraft.pockets) {
        pocket.isRecurring = recurringIds.has(pocket.id);
      }
    }

    const draft = this.setupDraft;
    const exactFormat = this.store.getMoneyFormatOptions(false);
    const sym = exactFormat.currencySymbol;
    const existingMonths = this.store.listAvailableMonths();
    const existingSet = new Set(existingMonths);
    const currentMonth = getCurrentMonthKey();

    const root = this.createViewShell(container, "finplans-root-form finplans-root-setup");

    // Top bar
    const topBar = root.createDiv({ cls: "finplans-topbar" });
    if (fromMonths) {
      const backWrap = topBar.createDiv({ cls: "finplans-back-header" });
      const backBtn = backWrap.createEl("button", {
        cls: "finplans-icon-btn",
        attr: {
          type: "button",
          "aria-label": "Back to months"
        }
      });
      setIcon(backBtn, "arrow-left");
      backBtn.addEventListener("click", () => {
        this.setupDraft = null;
        this.route = { kind: "months-list" };
        void this.render();
      });
      const titleGroup = backWrap.createDiv({ cls: "finplans-title-group" });
      titleGroup.createEl("h2", {
        cls: "finplans-month-title",
        text: "Plan new month"
      });
      titleGroup.createDiv({
        cls: "finplans-subtitle",
        text: "Fresh month with zero rollover"
      });
    } else {
      const titleGroup = topBar.createDiv({ cls: "finplans-title-group" });
      titleGroup.createEl("h2", {
        cls: "finplans-month-title",
        text: `Set up ${formatMonthLabel(draft.month)}`
      });
      titleGroup.createDiv({
        cls: "finplans-subtitle",
        text: "Fresh month with zero rollover"
      });
      this.renderHeaderNavIcons(topBar, () => {
        void this.refreshSetupDraftFromRecurring(draft);
      });
    }

    const card = root.createDiv({ cls: "finplans-setup-card" });

    // Sticky footer: unallocated preview + start button (outside the scroll area)
    const footer = container.createDiv({ cls: "finplans-sticky-footer" });
    const errorEl = footer.createDiv({ cls: "finplans-form-error" });
    const footerRow = footer.createDiv({ cls: "finplans-sticky-footer-row" });
    const previewBanner = footerRow.createDiv({ cls: "finplans-setup-preview" });
    const startBtn = footerRow.createEl("button", {
      cls: "mod-cta finplans-btn-primary",
      text: "Start month",
      attr: { type: "button" }
    });

    if (Platform.isMobile) {
      let blurTimer: number | null = null;
      container.addEventListener("focusin", (evt) => {
        if (blurTimer !== null) {
          window.clearTimeout(blurTimer);
          blurTimer = null;
        }
        const t = evt.target;
        if (t instanceof Node && t.instanceOf(HTMLInputElement) && card.contains(t)) {
          footer.addClass("is-keyboard-open");
        }
      });
      container.addEventListener("focusout", () => {
        blurTimer = window.setTimeout(() => {
          footer.removeClass("is-keyboard-open");
        }, 150);
      });
    }

    // Month + Year picker
    const parsedDraftMonth = parseMonthKey(draft.month);
    const nowYear = new Date().getFullYear();
    const selectedYear = parsedDraftMonth?.year ?? nowYear;
    const selectedMonthIdx = parsedDraftMonth?.monthIndex ?? new Date().getMonth();

    const pickerRow = card.createDiv({ cls: "finplans-month-picker-row" });

    const monthField = pickerRow.createDiv({ cls: "finplans-field" });
    monthField.createEl("label", {
      cls: "finplans-label",
      text: "Month",
      attr: { for: "finplans-setup-month" }
    });
    const monthSelect = monthField.createEl("select", {
      cls: "finplans-select",
      attr: { id: "finplans-setup-month" }
    });
    for (let i = 0; i < MONTH_NAMES.length; i++) {
      const name = MONTH_NAMES[i] ?? "";
      const opt = monthSelect.createEl("option", {
        text: name,
        attr: { value: String(i) }
      });
      if (i === selectedMonthIdx) {
        opt.selected = true;
      }
    }

    const yearField = pickerRow.createDiv({ cls: "finplans-field" });
    yearField.createEl("label", {
      cls: "finplans-label",
      text: "Year",
      attr: { for: "finplans-setup-year" }
    });
    const yearSelect = yearField.createEl("select", {
      cls: "finplans-select",
      attr: { id: "finplans-setup-year" }
    });
    const minYear = Math.min(nowYear, selectedYear) - 5;
    const maxYear = Math.max(nowYear, selectedYear) + 5;
    for (let y = minYear; y <= maxYear; y++) {
      const opt = yearSelect.createEl("option", {
        text: String(y),
        attr: { value: String(y) }
      });
      if (y === selectedYear) {
        opt.selected = true;
      }
    }

    const duplicateSlot = card.createDiv();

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
        text: "Unallocated"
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
          this.renderRecurringIcon(info);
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

    const syncSelectedMonth = (): void => {
      const y = Number.parseInt(yearSelect.value, 10);
      const m = Number.parseInt(monthSelect.value, 10);
      draft.month = buildMonthKey(y, m);
      duplicateSlot.empty();

      const isDup = existingSet.has(draft.month);
      if (isDup) {
        const dupBanner = duplicateSlot.createDiv({ cls: "finplans-duplicate-banner" });
        dupBanner.createSpan({
          cls: "finplans-duplicate-text",
          text: `${formatMonthLabel(draft.month)} already exists.`
        });
        const openBtn = dupBanner.createEl("button", {
          cls: "finplans-chip-btn",
          text: `Open ${formatMonthLabel(draft.month)}`,
          attr: { type: "button" }
        });
        openBtn.addEventListener("click", () => {
          const target = draft.month;
          this.setupDraft = null;
          this.route = target === currentMonth
            ? { kind: "home" }
            : { kind: "month", month: target };
          void this.render();
        });
      }

      startBtn.disabled = isDup;
      startBtn.setText(`Start ${formatMonthLabel(draft.month)}`);
    };

    monthSelect.addEventListener("change", syncSelectedMonth);
    yearSelect.addEventListener("change", syncSelectedMonth);
    syncSelectedMonth();

    startBtn.addEventListener("click", () => {
      if (existingSet.has(draft.month)) {
        return;
      }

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
          const targetMonth = draft.month;
          const newPlan: MonthlyPlan = {
            month: targetMonth,
            baseIncome: incomeMinor,
            extraIncomes: [],
            pockets
          };
          await this.store.createMonthPlan(newPlan);
          this.setupDraft = null;
          this.route = targetMonth === currentMonth
            ? { kind: "home" }
            : { kind: "month", month: targetMonth };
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

  private renderRecurringIcon(parent: HTMLElement): void {
    const icon = parent.createSpan({
      cls: "finplans-recurring-icon",
      attr: { "aria-label": "Recurring", role: "img" }
    });
    setIcon(icon, "repeat");
  }

  private renderHeaderNavIcons(
    topBar: HTMLElement,
    onRefreshTemplate: () => void
  ): void {
    const navGroup = topBar.createDiv({ cls: "finplans-nav-icons" });

    const fundsBtn = navGroup.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": "Funds"
      }
    });
    setIcon(fundsBtn, ICON_FUNDS_CHEST);
    fundsBtn.addEventListener("click", () => {
      this.route = { kind: "funds" };
      void this.render();
    });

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

    const monthsBtn = navGroup.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": "View months"
      }
    });
    setIcon(monthsBtn, "calendar");
    monthsBtn.addEventListener("click", () => {
      this.route = { kind: "months-list" };
      void this.render();
    });

    const moreBtn = navGroup.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": "Month options"
      }
    });
    setIcon(moreBtn, "more-vertical");
    moreBtn.addEventListener("click", (evt) => {
      this.openSetupMonthMenu(evt, onRefreshTemplate);
    });
  }

  private openSetupMonthMenu(evt: MouseEvent, onRefreshTemplate: () => void): void {
    const menu = new Menu();
    menu.addItem((item) => {
      item
        .setTitle("Refresh template")
        .setIcon("refresh-cw")
        .onClick(onRefreshTemplate);
    });
    menu.showAtMouseEvent(evt);
  }

  private openMonthMenu(
    evt: MouseEvent,
    plan: MonthlyPlan,
    summary: MonthBudgetSummary,
    currentMonth: string,
    returnRoute: ReturnRoute
  ): void {
    const menu = new Menu();

    menu.addItem((item) => {
      item
        .setTitle("See expenses")
        .setIcon("list")
        .onClick(() => {
          this.selectedExpensesPocketId = null;
          this.route = { kind: "expenses", month: plan.month, returnTo: returnRoute };
          void this.render();
        });
    });

    menu.addItem((item) => {
      item
        .setTitle("Refresh template")
        .setIcon("refresh-cw")
        .onClick(() => {
          void this.refreshMonthFromRecurring(plan.month);
        });
    });

    menu.addItem((item) => {
      item
        .setTitle("Change month")
        .setIcon("calendar")
        .onClick(() => {
          const existingMonths = this.store.listAvailableMonths();
          new ChangeMonthModal(this.app, plan.month, existingMonths, async (newMonth) => {
            await this.store.renameMonth(plan.month, newMonth);
            new Notice(`Moved to ${formatMonthLabel(newMonth)}.`);
            this.route = newMonth === currentMonth
              ? { kind: "home" }
              : { kind: "month", month: newMonth };
            await this.render();
          }).open();
        });
    });

    menu.addSeparator();

    menu.addItem((item) => {
      item
        .setTitle("Delete month")
        .setIcon("trash-2")
        .setWarning(true)
        .onClick(() => {
          let totalExpenses = 0;
          for (const p of summary.pockets) {
            totalExpenses += p.expenseCount;
          }
          const expenseSuffix = totalExpenses === 1
            ? "1 logged expense"
            : `${totalExpenses} logged expenses`;
          const baseMsg = totalExpenses > 0
            ? `Delete ${formatMonthLabel(plan.month)}? This will also move ${expenseSuffix} to trash.`
            : `Delete ${formatMonthLabel(plan.month)}?`;
          const msg = summary.fundTransactions.length > 0
            ? `${baseMsg} Fund balances will not change.`
            : baseMsg;

          new ConfirmDeleteModal(this.app, {
            title: "Delete month",
            message: msg,
            confirmLabel: "Delete month",
            onConfirm: async () => {
              await this.store.deleteMonth(plan.month);
              new Notice(`Deleted ${formatMonthLabel(plan.month)}.`);
              this.route = plan.month === currentMonth
                ? { kind: "home" }
                : { kind: "months-list" };
              await this.render();
            }
          }).open();
        });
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

  private buildFundsById(config: FundsConfig): Map<string, Fund> {
    const map = new Map<string, Fund>();
    for (const fund of config.funds) {
      map.set(fund.id, fund);
    }
    return map;
  }

  private async loadIncomeModalSnapshot(month: string): Promise<IncomeModalSnapshot> {
    const [{ plan, expenses }, fundsData] = await Promise.all([
      this.store.loadMonthData(month),
      this.store.loadFundsData()
    ]);
    if (!plan) {
      throw new Error(`No monthly plan found for ${month}.`);
    }
    const summary = computeMonthSummary(plan, expenses, fundsData.transactions);
    const overview = computeFundsSummary(fundsData.config, fundsData.transactions);
    return {
      plan,
      summary,
      funds: overview.funds,
      fundsById: this.buildFundsById(fundsData.config)
    };
  }

  private renderMonthWorkspace(
    container: HTMLElement,
    plan: MonthlyPlan,
    summary: MonthBudgetSummary,
    currentMonth: string,
    fundsConfig: FundsConfig,
    funds: FundSummary[]
  ): void {
    const settings = this.store.getCurrentSettings();
    const cardFormat = this.store.getMoneyFormatOptions(true);
    const exactFormat = this.store.getMoneyFormatOptions(false);
    const sym = exactFormat.currencySymbol;

    const monthKind = classifyMonth(plan.month, currentMonth);
    const isPastMonth = monthKind === "past";

    const root = this.createViewShell(container);

    if (monthKind !== "current") {
      const bannerCls = monthKind === "upcoming"
        ? "finplans-past-banner is-upcoming"
        : "finplans-past-banner";
      const banner = root.createDiv({ cls: bannerCls });
      banner.createSpan({
        cls: "finplans-past-banner-text",
        text: monthKind === "upcoming"
          ? `Viewing upcoming month: ${formatMonthLabel(plan.month)}`
          : `Viewing past month: ${formatMonthLabel(plan.month)}`
      });
      const bannerActions = banner.createDiv({ cls: "finplans-past-banner-actions" });

      const currentBtn = bannerActions.createEl("button", {
        cls: "finplans-chip-btn",
        text: "Back to current month",
        attr: { type: "button" }
      });
      currentBtn.addEventListener("click", () => {
        this.route = { kind: "home" };
        void this.render();
      });
    }

    const topBar = root.createDiv({ cls: "finplans-topbar" });
    const monthHeading = topBar.createDiv({ cls: "finplans-month-heading" });
    monthHeading.createEl("h2", {
      cls: "finplans-month-title",
      text: formatMonthLabel(plan.month)
    });

    const returnRoute: ReturnRoute = plan.month === currentMonth
      ? { kind: "home" }
      : { kind: "month", month: plan.month };
    const navGroup = topBar.createDiv({ cls: "finplans-nav-icons" });

    const fundsBtn = navGroup.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": "Funds"
      }
    });
    setIcon(fundsBtn, ICON_FUNDS_CHEST);
    fundsBtn.addEventListener("click", () => {
      this.route = { kind: "funds", returnTo: returnRoute };
      void this.render();
    });

    const recurringBtn = navGroup.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": "Recurring templates"
      }
    });
    setIcon(recurringBtn, "repeat");
    recurringBtn.addEventListener("click", () => {
      this.route = { kind: "recurring", returnTo: returnRoute };
      void this.render();
    });

    const monthsBtn = navGroup.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": "View months"
      }
    });
    setIcon(monthsBtn, "calendar");
    monthsBtn.addEventListener("click", () => {
      this.route = { kind: "months-list" };
      void this.render();
    });

    const moreBtn = navGroup.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": "Month options"
      }
    });
    setIcon(moreBtn, "more-vertical");
    moreBtn.addEventListener("click", (evt) => {
      this.openMonthMenu(evt, plan, summary, currentMonth, returnRoute);
    });

    const openIncomeModal = (initialTab: IncomeActionTab): void => {
      const initialSnapshot: IncomeModalSnapshot = {
        plan,
        summary,
        funds,
        fundsById: this.buildFundsById(fundsConfig)
      };
      new IncomeActionModal(
        this.app,
        initialSnapshot,
        exactFormat,
        settings.timeFormat,
        {
          onAddIncome: async (amount, note) => {
            await this.store.addExtraIncome(plan.month, amount, note);
            const next = await this.loadIncomeModalSnapshot(plan.month);
            await this.render();
            return next;
          },
          onChangeBaseIncome: async (newBase) => {
            await this.store.updateBaseIncome(plan.month, newBase);
            const next = await this.loadIncomeModalSnapshot(plan.month);
            await this.render();
            return next;
          },
          onDeleteExtraIncome: async (extraId) => {
            await this.store.deleteExtraIncome(plan.month, extraId);
            const next = await this.loadIncomeModalSnapshot(plan.month);
            await this.render();
            return next;
          },
          onMoveToFund: async (targetFund, amount, note) => {
            await this.store.addFundTransaction({
              type: "month_to_fund",
              amount,
              toFundId: targetFund.id,
              toFundName: targetFund.name,
              month: plan.month,
              note
            });
            const next = await this.loadIncomeModalSnapshot(plan.month);
            await this.render();
            return next;
          },
          onDeleteFundTransaction: async (filePath) => {
            await this.store.deleteFundTransaction(filePath);
            const next = await this.loadIncomeModalSnapshot(plan.month);
            await this.render();
            return next;
          },
          onCreateFund: async (name, target) => {
            const fund = await this.store.addFund(name, target);
            const next = await this.loadIncomeModalSnapshot(plan.month);
            await this.render();
            return { snapshot: next, fund };
          }
        },
        initialTab
      ).open();
    };

    // Summary header: Income | Unallocated | Total remaining (all 1-tap interactive)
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
      openIncomeModal("add");
    });

    const unallocatedCard = summaryGrid.createEl("button", {
      cls: "finplans-summary-card finplans-summary-card-interactive",
      attr: {
        type: "button",
        "aria-label": "Move unallocated income to a fund"
      }
    });
    const unallocatedTop = unallocatedCard.createDiv({ cls: "finplans-summary-label-row" });
    unallocatedTop.createSpan({ cls: "finplans-summary-label", text: "Unallocated" });
    const unallocatedIcon = unallocatedTop.createSpan({ cls: "finplans-summary-cue-icon" });
    setIcon(unallocatedIcon, "arrow-right");
    unallocatedCard.createDiv({
      cls: summary.unallocated < 0
        ? "finplans-summary-value is-negative"
        : "finplans-summary-value",
      text: formatMoney(summary.unallocated, cardFormat)
    });
    unallocatedCard.addEventListener("click", () => {
      openIncomeModal("move-to-fund");
    });

    const remainingCard = summaryGrid.createEl("button", {
      cls: "finplans-summary-card finplans-summary-card-interactive",
      attr: {
        type: "button",
        "aria-label": "See all expenses for this month"
      }
    });
    const remainingTop = remainingCard.createDiv({ cls: "finplans-summary-label-row" });
    const remainingLabel = remainingTop.createSpan({ cls: "finplans-summary-label" });
    remainingLabel.createSpan({ cls: "label-full", text: "Total remaining" });
    remainingLabel.createSpan({ cls: "label-short", text: "Remaining" });
    const remainingIcon = remainingTop.createSpan({ cls: "finplans-summary-cue-icon" });
    setIcon(remainingIcon, "list");
    remainingCard.createDiv({
      cls: summary.totalRemaining < 0
        ? "finplans-summary-value is-negative"
        : "finplans-summary-value",
      text: formatMoney(summary.totalRemaining, cardFormat)
    });
    remainingCard.addEventListener("click", () => {
      this.selectedExpensesPocketId = null;
      this.route = { kind: "expenses", month: plan.month, returnTo: returnRoute };
      void this.render();
    });

    // Expense pockets list
    const pocketsContainer = root.createDiv({ cls: "finplans-pocket-list" });
    if (summary.pockets.length === 0) {
      pocketsContainer.createDiv({
        cls: "finplans-empty-state",
        text: "No pockets yet. Tap + to add your first expense pocket."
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

    // Floating "+" bubble (FAB) to add a pocket
    this.renderFab(container, "Add pocket", () => {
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
    const classes = ["finplans-pocket-card"];
    if (isDepleted) {
      classes.push("is-depleted");
    }
    if (this.pendingHighlightPocketId === summary.pocket.id) {
      classes.push("is-just-updated");
      this.pendingHighlightPocketId = null;
    }
    const card = listEl.createDiv({
      cls: classes.join(" "),
      attr: {
        role: "button",
        tabindex: "0",
        "aria-label": `${summary.pocket.name}, remaining ${formatMoney(summary.remaining, cardFormat)}`
      }
    });

    const openPrimaryModal = (): void => {
      new PocketActionModal(this.app, summary, exactFormat, {
        onAddExpense: async (amount, note, category) => {
          await this.store.addExpense(month, summary.pocket, amount, note, category);
          this.pendingHighlightPocketId = summary.pocket.id;
          await this.render();
        },
        onChangeSize: async (newAmount) => {
          await this.store.updatePocketSize(month, summary.pocket.id, newAmount);
          this.pendingHighlightPocketId = summary.pocket.id;
          await this.render();
        }
      }).open();
    };

    let longPressTimer: number | null = null;
    let longPressFired = false;
    let lastMenuAt = 0;
    let startX = 0;
    let startY = 0;

    const openMenuAt = (x: number, y: number): void => {
      lastMenuAt = Date.now();
      this.openPocketContextMenu({ x, y }, month, summary, exactFormat, settings, isPastMonth);
    };
    const cancelLongPress = (): void => {
      if (longPressTimer !== null) {
        window.clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    };

    card.addEventListener("pointerdown", (evt) => {
      const target = evt.target;
      const onMenuBtn =
        target instanceof Node &&
        target.instanceOf(Element) &&
        target.closest(".finplans-pocket-menu-btn") !== null;
      if (evt.pointerType === "mouse" || onMenuBtn) {
        return;
      }
      longPressFired = false;
      startX = evt.clientX;
      startY = evt.clientY;
      cancelLongPress();
      longPressTimer = window.setTimeout(() => {
        longPressTimer = null;
        longPressFired = true;
        openMenuAt(startX, startY);
      }, 500);
    });
    card.addEventListener("pointermove", (evt) => {
      if (
        longPressTimer !== null &&
        Math.hypot(evt.clientX - startX, evt.clientY - startY) > 10
      ) {
        cancelLongPress();
      }
    });
    card.addEventListener("pointerup", cancelLongPress);
    card.addEventListener("pointercancel", cancelLongPress);
    card.addEventListener("pointerleave", cancelLongPress);
    card.addEventListener("contextmenu", (evt) => {
      evt.preventDefault();
      if (Date.now() - lastMenuAt < 800) {
        return;
      }
      cancelLongPress();
      openMenuAt(evt.clientX, evt.clientY);
    });

    card.addEventListener("click", () => {
      if (longPressFired) {
        longPressFired = false;
        return;
      }
      openPrimaryModal();
    });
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
      this.renderRecurringIcon(nameWrap);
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
      const rect = menuBtn.getBoundingClientRect();
      lastMenuAt = Date.now();
      this.openPocketContextMenu(
        { x: rect.left, y: rect.bottom },
        month,
        summary,
        exactFormat,
        settings,
        isPastMonth
      );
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
    anchor: { x: number; y: number },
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

    menu.showAtPosition(anchor);
  }

  private async renderRecurringView(
    container: HTMLElement,
    gen: number,
    returnTo?: ReturnRoute
  ): Promise<void> {
    const recurring = await this.store.loadRecurring();
    if (gen !== this.renderGeneration) {
      return;
    }

    const exactFormat = this.store.getMoneyFormatOptions(false);
    const sym = exactFormat.currencySymbol;
    const root = this.createViewShell(container, "finplans-root-form");

    const backLabel = returnTo?.kind === "month"
      ? `Back to ${formatMonthLabel(returnTo.month)}`
      : "Back to home";

    const topBar = root.createDiv({ cls: "finplans-topbar" });
    const backWrap = topBar.createDiv({ cls: "finplans-back-header" });
    const backBtn = backWrap.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": backLabel
      }
    });
    setIcon(backBtn, "arrow-left");
    backBtn.addEventListener("click", () => {
      this.route = returnTo ?? { kind: "home" };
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

    // Default monthly income row (tap to edit, same pattern as templates)
    const defaultList = root.createDiv({ cls: "finplans-pocket-list" });
    const incomeRow = defaultList.createDiv({
      cls: "finplans-template-row",
      attr: { role: "button", tabindex: "0" }
    });
    const openIncomeEdit = (): void => {
      new PocketFormModal(this.app, sym, {
        mode: "amount-only",
        title: "Default monthly income",
        amountLabel: `Default monthly income (${sym})`,
        initialAmount: recurring.defaultIncome,
        submitLabel: "Save income",
        onSubmit: async (amount) => {
          await this.store.updateDefaultIncome(amount);
          new Notice("Default monthly income saved.");
          await this.render();
        }
      }).open();
    };
    incomeRow.addEventListener("click", openIncomeEdit);
    incomeRow.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.preventDefault();
        openIncomeEdit();
      }
    });
    const incomeInfo = incomeRow.createDiv({ cls: "finplans-entry-info" });
    incomeInfo.createSpan({ cls: "finplans-pocket-name", text: "Default monthly income" });
    incomeInfo.createSpan({
      cls: "finplans-entry-meta",
      text: formatMoney(recurring.defaultIncome, exactFormat)
    });
    const incomeChevron = incomeRow.createSpan({ cls: "finplans-row-chevron" });
    setIcon(incomeChevron, "pencil");

    // Recurring templates list
    const list = root.createDiv({ cls: "finplans-pocket-list" });
    if (recurring.pockets.length === 0) {
      list.createDiv({
        cls: "finplans-empty-state",
        text: "No recurring pocket templates yet. Tap + to add one."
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
            message: `Remove "${template.name}" from recurring templates? Existing pockets in your months will stay, and it will no longer pre-fill future months.`,
            confirmLabel: "Delete template",
            onConfirm: async () => {
              await this.store.deleteRecurringPocket(template.id);
              await this.render();
            }
          }).open();
        });
      }
    }

    this.renderFab(container, "Add recurring pocket", () => {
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

  private async renderExpensesView(
    container: HTMLElement,
    month: string,
    returnTo: ReturnRoute,
    gen: number
  ): Promise<void> {
    const { plan, expenses } = await this.store.loadMonthData(month);
    if (gen !== this.renderGeneration) {
      return;
    }
    if (!plan) {
      this.route = returnTo;
      await this.render();
      return;
    }

    if (
      this.selectedExpensesPocketId !== null &&
      !plan.pockets.some((p) => p.id === this.selectedExpensesPocketId)
    ) {
      this.selectedExpensesPocketId = null;
    }

    const settings = this.store.getCurrentSettings();
    const exactFormat = this.store.getMoneyFormatOptions(false);
    const allItems = getAllMonthExpensesSorted(plan, expenses);
    const filteredItems = this.selectedExpensesPocketId === null
      ? allItems
      : allItems.filter((item) => item.pocketId === this.selectedExpensesPocketId);

    let filteredTotal: MinorUnits = 0;
    for (const item of filteredItems) {
      filteredTotal += item.amount;
    }

    const root = this.createViewShell(container);

    const backLabel = returnTo.kind === "month"
      ? `Back to ${formatMonthLabel(returnTo.month)}`
      : "Back to home";

    const topBar = root.createDiv({ cls: "finplans-topbar" });
    const backWrap = topBar.createDiv({ cls: "finplans-back-header" });
    const backBtn = backWrap.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": backLabel
      }
    });
    setIcon(backBtn, "arrow-left");
    backBtn.addEventListener("click", () => {
      this.route = returnTo;
      void this.render();
    });
    const titleGroup = backWrap.createDiv({ cls: "finplans-title-group" });
    titleGroup.createEl("h2", {
      cls: "finplans-month-title",
      text: "Expenses"
    });
    titleGroup.createDiv({
      cls: "finplans-subtitle",
      text: formatMonthLabel(month)
    });

    const summaryBar = root.createDiv({ cls: "finplans-expenses-summary" });
    summaryBar.createSpan({
      cls: "finplans-expenses-summary-total",
      text: `Spent ${formatMoney(filteredTotal, exactFormat)}`
    });
    summaryBar.createSpan({
      cls: "finplans-expenses-summary-count",
      text: filteredItems.length === 1 ? "1 expense" : `${filteredItems.length} expenses`
    });

    if (plan.pockets.length > 0) {
      const chipRow = root.createDiv({ cls: "finplans-filter-chips" });
      const allChip = chipRow.createEl("button", {
        cls: this.selectedExpensesPocketId === null
          ? "finplans-filter-chip is-active"
          : "finplans-filter-chip",
        text: "All",
        attr: { type: "button" }
      });
      allChip.addEventListener("click", () => {
        if (this.selectedExpensesPocketId !== null) {
          this.selectedExpensesPocketId = null;
          void this.render();
        }
      });

      for (const pocket of plan.pockets) {
        const chip = chipRow.createEl("button", {
          cls: this.selectedExpensesPocketId === pocket.id
            ? "finplans-filter-chip is-active"
            : "finplans-filter-chip",
          text: pocket.name,
          attr: { type: "button" }
        });
        chip.addEventListener("click", () => {
          if (this.selectedExpensesPocketId !== pocket.id) {
            this.selectedExpensesPocketId = pocket.id;
            void this.render();
          }
        });
      }
    }

    if (filteredItems.length === 0) {
      root.createDiv({
        cls: "finplans-empty-state",
        text: this.selectedExpensesPocketId === null
          ? "No expenses logged this month."
          : "No expenses logged for this pocket."
      });
      return;
    }

    const list = root.createDiv({ cls: "finplans-feed-list" });
    for (const group of groupByLocalDay(filteredItems)) {
      list.createDiv({ cls: "finplans-day-heading", text: group.heading });
      for (const item of group.items) {
        const row = list.createDiv({ cls: "finplans-entry-row" });
        const info = row.createDiv({ cls: "finplans-entry-info" });

        const topRow = info.createDiv({ cls: "finplans-entry-top" });
        topRow.createSpan({
          cls: "finplans-entry-amount",
          text: formatMoney(item.amount, exactFormat)
        });
        topRow.createSpan({
          cls: "finplans-pill",
          text: item.pocketName
        });
        const categoryLabel = getExpenseCategoryLabel(item.category);
        if (categoryLabel) {
          topRow.createSpan({
            cls: "finplans-pill finplans-pill-category",
            text: categoryLabel
          });
        }

        const metaParts: string[] = [];
        if (item.note) {
          metaParts.push(item.note);
        }
        if (item.createdAt) {
          const time = formatLocalTime(item.createdAt, settings.timeFormat);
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
        attachTwoTapConfirm(delBtn, () => {
          delBtn.disabled = true;
          void (async () => {
            try {
              await this.store.deleteExpense(item.filePath);
              await this.render();
            } catch (err) {
              delBtn.disabled = false;
              const message = err instanceof Error ? err.message : "Failed to delete expense.";
              new Notice(message);
            }
          })();
        });
      }
    }
  }

  private async renderFundsView(
    container: HTMLElement,
    gen: number,
    returnTo?: ReturnRoute
  ): Promise<void> {
    const { config, transactions } = await this.store.loadFundsData();
    if (gen !== this.renderGeneration) {
      return;
    }

    const overview = computeFundsSummary(config, transactions);
    const fundsById = this.buildFundsById(config);
    const existingMonths = this.store.listAvailableMonths();
    const currentMonth = getCurrentMonthKey();

    const settings = this.store.getCurrentSettings();
    const cardFormat = this.store.getMoneyFormatOptions(true);
    const exactFormat = this.store.getMoneyFormatOptions(false);
    const sym = exactFormat.currencySymbol;

    const root = this.createViewShell(container);

    const backLabel = returnTo?.kind === "month"
      ? `Back to ${formatMonthLabel(returnTo.month)}`
      : "Back to home";

    const topBar = root.createDiv({ cls: "finplans-topbar" });
    const backWrap = topBar.createDiv({ cls: "finplans-back-header" });
    const backBtn = backWrap.createEl("button", {
      cls: "finplans-icon-btn",
      attr: {
        type: "button",
        "aria-label": backLabel
      }
    });
    setIcon(backBtn, "arrow-left");
    backBtn.addEventListener("click", () => {
      this.route = returnTo ?? { kind: "home" };
      void this.render();
    });
    backWrap.createEl("h2", {
      cls: "finplans-month-title",
      text: "Funds"
    });

    const summaryCard = root.createDiv({ cls: "finplans-funds-summary-card" });
    summaryCard.createDiv({
      cls: "finplans-summary-label",
      text: "Total in funds"
    });
    summaryCard.createDiv({
      cls: "finplans-funds-summary-value",
      text: formatMoney(overview.totalBalance, cardFormat)
    });
    summaryCard.createDiv({
      cls: "finplans-entry-meta",
      text: overview.funds.length === 1
        ? "1 active fund"
        : `${overview.funds.length} active funds`
    });

    const list = root.createDiv({ cls: "finplans-pocket-list" });
    if (overview.funds.length === 0) {
      list.createDiv({
        cls: "finplans-empty-state",
        text: "No funds yet. Tap + to create your first fund."
      });
    } else {
      for (const fundSummary of overview.funds) {
        this.renderFundCard(
          list,
          fundSummary,
          overview.funds,
          fundsById,
          existingMonths,
          currentMonth,
          cardFormat,
          exactFormat,
          settings
        );
      }
    }

    this.renderFab(container, "Add fund", () => {
      new FundFormModal(this.app, sym, {
        mode: "create",
        title: "Create fund",
        onSubmit: async (name, target) => {
          const created = await this.store.addFund(name, target);
          this.pendingHighlightFundId = created.id;
          await this.render();
        }
      }).open();
    });
  }

  private renderFundCard(
    listEl: HTMLElement,
    summary: FundSummary,
    allFunds: FundSummary[],
    fundsById: Map<string, Fund>,
    existingMonths: string[],
    currentMonth: string,
    cardFormat: MoneyFormatOptions,
    exactFormat: MoneyFormatOptions,
    settings: FinPlansSettings
  ): void {
    const classes = ["finplans-pocket-card"];
    if (this.pendingHighlightFundId === summary.fund.id) {
      classes.push("is-just-updated");
      this.pendingHighlightFundId = null;
    }

    const card = listEl.createDiv({
      cls: classes.join(" "),
      attr: {
        role: "button",
        tabindex: "0",
        "aria-label": `${summary.fund.name}, balance ${formatMoney(summary.balance, cardFormat)}`
      }
    });

    const openActionModal = (): void => {
      new FundActionModal(
        this.app,
        summary,
        allFunds,
        existingMonths,
        currentMonth,
        exactFormat,
        {
          onMoveToMonth: async (month, amount, note) => {
            await this.store.addFundTransaction({
              type: "fund_to_month",
              amount,
              fromFundId: summary.fund.id,
              fromFundName: summary.fund.name,
              month,
              note
            });
            this.pendingHighlightFundId = summary.fund.id;
            await this.render();
          },
          onMoveToFund: async (targetFund, amount, note) => {
            await this.store.addFundTransaction({
              type: "fund_to_fund",
              amount,
              fromFundId: summary.fund.id,
              fromFundName: summary.fund.name,
              toFundId: targetFund.id,
              toFundName: targetFund.name,
              note
            });
            this.pendingHighlightFundId = summary.fund.id;
            await this.render();
          },
          onDeposit: async (amount, note) => {
            await this.store.addFundTransaction({
              type: "deposit",
              amount,
              toFundId: summary.fund.id,
              toFundName: summary.fund.name,
              note
            });
            this.pendingHighlightFundId = summary.fund.id;
            await this.render();
          },
          onWithdraw: async (amount, note) => {
            await this.store.addFundTransaction({
              type: "withdraw",
              amount,
              fromFundId: summary.fund.id,
              fromFundName: summary.fund.name,
              note
            });
            this.pendingHighlightFundId = summary.fund.id;
            await this.render();
          }
        }
      ).open();
    };

    let longPressTimer: number | null = null;
    let longPressFired = false;
    let lastMenuAt = 0;
    let startX = 0;
    let startY = 0;

    const openMenuAt = (x: number, y: number): void => {
      lastMenuAt = Date.now();
      this.openFundContextMenu({ x, y }, summary, fundsById, exactFormat, settings);
    };
    const cancelLongPress = (): void => {
      if (longPressTimer !== null) {
        window.clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    };

    card.addEventListener("pointerdown", (evt) => {
      const target = evt.target;
      const onMenuBtn =
        target instanceof Node &&
        target.instanceOf(Element) &&
        target.closest(".finplans-pocket-menu-btn") !== null;
      if (evt.pointerType === "mouse" || onMenuBtn) {
        return;
      }
      longPressFired = false;
      startX = evt.clientX;
      startY = evt.clientY;
      cancelLongPress();
      longPressTimer = window.setTimeout(() => {
        longPressTimer = null;
        longPressFired = true;
        openMenuAt(startX, startY);
      }, 500);
    });
    card.addEventListener("pointermove", (evt) => {
      if (
        longPressTimer !== null &&
        Math.hypot(evt.clientX - startX, evt.clientY - startY) > 10
      ) {
        cancelLongPress();
      }
    });
    card.addEventListener("pointerup", cancelLongPress);
    card.addEventListener("pointercancel", cancelLongPress);
    card.addEventListener("pointerleave", cancelLongPress);
    card.addEventListener("contextmenu", (evt) => {
      evt.preventDefault();
      if (Date.now() - lastMenuAt < 800) {
        return;
      }
      cancelLongPress();
      openMenuAt(evt.clientX, evt.clientY);
    });

    card.addEventListener("click", () => {
      if (longPressFired) {
        longPressFired = false;
        return;
      }
      openActionModal();
    });
    card.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.preventDefault();
        openActionModal();
      }
    });

    const topRow = card.createDiv({ cls: "finplans-pocket-top" });
    const nameWrap = topRow.createDiv({ cls: "finplans-pocket-name-wrap" });
    nameWrap.createSpan({ cls: "finplans-pocket-name", text: summary.fund.name });

    const menuBtn = topRow.createEl("button", {
      cls: "finplans-icon-btn finplans-pocket-menu-btn",
      attr: {
        type: "button",
        "aria-label": `Options for ${summary.fund.name}`
      }
    });
    setIcon(menuBtn, "more-vertical");

    menuBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      const rect = menuBtn.getBoundingClientRect();
      lastMenuAt = Date.now();
      this.openFundContextMenu(
        { x: rect.left, y: rect.bottom },
        summary,
        fundsById,
        exactFormat,
        settings
      );
    });
    menuBtn.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.stopPropagation();
      }
    });

    card.createDiv({
      cls: "finplans-pocket-remaining",
      text: formatMoney(summary.balance, cardFormat)
    });

    const bottomRow = card.createDiv({ cls: "finplans-pocket-bottom" });
    const hasTarget = summary.fund.target !== undefined && summary.fund.target > 0;
    if (hasTarget && summary.fund.target !== undefined) {
      bottomRow.createDiv({
        cls: "finplans-pocket-subtext",
        text: `Saved ${formatMoney(summary.balance, cardFormat)} of ${formatMoney(summary.fund.target, cardFormat)}`
      });
      if (settings.showProgressBars) {
        const pct = Math.min(100, Math.max(0, Math.round((summary.balance / summary.fund.target) * 100)));
        const isComplete = summary.balance >= summary.fund.target;
        bottomRow.createEl("progress", {
          cls: isComplete ? "finplans-progress is-complete" : "finplans-progress",
          attr: {
            max: "100",
            value: String(pct)
          }
        });
      }
    } else {
      const activityText = summary.transactionCount === 0
        ? "No activity yet"
        : summary.transactionCount === 1
          ? "1 entry"
          : `${summary.transactionCount} entries`;
      bottomRow.createDiv({
        cls: "finplans-pocket-subtext",
        text: activityText
      });
    }
  }

  private openFundContextMenu(
    anchor: { x: number; y: number },
    summary: FundSummary,
    fundsById: Map<string, Fund>,
    exactFormat: MoneyFormatOptions,
    settings: FinPlansSettings
  ): void {
    const sym = exactFormat.currencySymbol;
    const menu = new Menu();

    menu.addItem((item) => {
      item
        .setTitle("Manage history")
        .setIcon("list")
        .onClick(() => {
          new FundHistoryModal(
            this.app,
            summary,
            fundsById,
            exactFormat,
            settings.timeFormat,
            async (filePath) => {
              await this.store.deleteFundTransaction(filePath);
              await this.render();
            }
          ).open();
        });
    });

    menu.addItem((item) => {
      item
        .setTitle("Edit fund")
        .setIcon("pencil")
        .onClick(() => {
          new FundFormModal(this.app, sym, {
            mode: "edit",
            title: "Edit fund",
            initialName: summary.fund.name,
            initialTarget: summary.fund.target,
            onSubmit: async (name, target) => {
              await this.store.updateFund(summary.fund.id, name, target);
              this.pendingHighlightFundId = summary.fund.id;
              await this.render();
            }
          }).open();
        });
    });

    menu.addSeparator();

    menu.addItem((item) => {
      item
        .setTitle("Delete fund")
        .setIcon("trash-2")
        .setWarning(true)
        .onClick(() => {
          const check = canDeleteFund(summary);
          if (!check.ok) {
            new Notice(check.reason);
            return;
          }

          new ConfirmDeleteModal(this.app, {
            title: "Delete fund",
            message: `Delete "${summary.fund.name}"? Past transfer notes will stay intact so historical months and other funds do not change.`,
            confirmLabel: "Delete fund",
            onConfirm: async () => {
              await this.store.deleteFund(summary.fund.id);
              await this.render();
            }
          }).open();
        });
    });

    menu.showAtPosition(anchor);
  }

  private async renderMonthsListView(
    container: HTMLElement,
    currentMonth: string,
    gen: number
  ): Promise<void> {
    const allMonths = this.store.listAvailableMonths();

    const loadingTimer = window.setTimeout(() => {
      if (gen === this.renderGeneration) {
        container.empty();
        container.createDiv({ cls: "finplans-loading", text: "Loading…" });
      }
    }, 150);
    let loaded: Array<MonthBudgetSummary | null>;
    try {
      const [fundTransactions, monthResults] = await Promise.all([
        this.store.loadFundTransactions(),
        Promise.all(allMonths.map((month) => this.store.loadMonthData(month)))
      ]);
      loaded = monthResults.map(({ plan, expenses }) =>
        plan ? computeMonthSummary(plan, expenses, fundTransactions) : null
      );
    } finally {
      window.clearTimeout(loadingTimer);
    }
    if (gen !== this.renderGeneration) {
      return;
    }
    const summaries = loaded.filter((x): x is MonthBudgetSummary => x !== null);

    const cardFormat = this.store.getMoneyFormatOptions(true);
    const root = this.createViewShell(container);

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
      text: "Months"
    });

    const list = root.createDiv({ cls: "finplans-pocket-list" });
    if (summaries.length === 0) {
      list.createDiv({
        cls: "finplans-empty-state",
        text: "No months planned yet. Tap + to plan your first month."
      });
    } else {
      for (const summary of summaries) {
        const kind = classifyMonth(summary.month, currentMonth);
        const card = list.createEl("button", {
          cls: "finplans-history-card",
          attr: { type: "button" }
        });

        const topRow = card.createDiv({ cls: "finplans-history-top" });
        const titleRow = topRow.createDiv({ cls: "finplans-history-title-row" });
        titleRow.createSpan({
          cls: "finplans-pocket-name",
          text: formatMonthLabel(summary.month)
        });
        const badgeCls = kind === "current"
          ? "finplans-pill finplans-pill-accent"
          : kind === "upcoming"
            ? "finplans-pill finplans-pill-upcoming"
            : "finplans-pill";
        const badgeText = kind === "current"
          ? "Current"
          : kind === "upcoming"
            ? "Upcoming"
            : "Past";
        titleRow.createSpan({ cls: badgeCls, text: badgeText });

        topRow.createSpan({
          cls: summary.totalRemaining < 0
            ? "finplans-history-remaining is-negative"
            : "finplans-history-remaining",
          text: formatMoney(summary.totalRemaining, cardFormat)
        });

        card.createDiv({
          cls: "finplans-entry-meta",
          text: `Spent ${formatMoney(summary.totalSpent, cardFormat)} of ${formatMoney(summary.totalIncome, cardFormat)}`
        });

        card.addEventListener("click", () => {
          this.route = summary.month === currentMonth
            ? { kind: "home" }
            : { kind: "month", month: summary.month };
          void this.render();
        });
      }
    }

    this.renderFab(container, "Plan new month", () => {
      const nextMonth = getDefaultNewMonthKey(allMonths, currentMonth);
      this.setupDraft = null;
      this.route = { kind: "setup", initialMonth: nextMonth, fromMonths: true };
      void this.render();
    });
  }
}
