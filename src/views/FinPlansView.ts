import { ItemView, Menu, Notice, Platform, type WorkspaceLeaf, setIcon } from "obsidian";
import {
  isElement,
  isHTMLElement,
  isHTMLInputElement,
  isHTMLSelectElement,
  isHTMLTextAreaElement
} from "../dom";
import { ICON_FUNDS_CHEST } from "../icons";
import {
  MONTH_NAMES,
  POCKET_FILTER_OPTIONS,
  type PocketFilter,
  buildMonthKey,
  classifyMonth,
  computeMonthSummary,
  computeSpendProgress,
  createInitialPlanFromRecurring,
  filterMonthExpenses,
  filterPocketSummaries,
  formatLocalTime,
  formatMonthLabel,
  generateShortId,
  getAdjacentMonthKeys,
  getAllMonthExpensesSorted,
  getCurrentMonthKey,
  getDefaultNewMonthKey,
  groupByLocalDay,
  orderPocketSummaries,
  parseMonthKey,
  syncPlanRecurringFlags
} from "../logic/budget";
import {
  MAX_CATEGORY_LABEL_LENGTH,
  addExpenseCategory,
  aggregateExpensesByCategory,
  areDefaultExpenseCategories,
  createDefaultExpenseCategories,
  deleteExpenseCategory,
  normalizeExpenseCategories,
  resolveExpenseCategory
} from "../logic/categories";
import { canDeleteFund, computeFundsSummary } from "../logic/funds";
import { buildExpenseTreemap } from "../logic/treemap";
import { formatInputAmount, formatMoney, parseMoneyInput } from "../logic/money";
import { ChangeMonthModal } from "../modals/ChangeMonthModal";
import { ConfirmDeleteModal } from "../modals/ConfirmDeleteModal";
import { ExpenseEditModal } from "../modals/ExpenseEditModal";
import { FundActionModal } from "../modals/FundActionModal";
import { FundFormModal } from "../modals/FundFormModal";
import { FundHistoryModal } from "../modals/FundHistoryModal";
import { IncomeActionModal, type IncomeActionTab, type IncomeModalSnapshot } from "../modals/IncomeActionModal";
import { MoveBudgetModal } from "../modals/MoveBudgetModal";
import { PocketActionModal } from "../modals/PocketActionModal";
import { PocketExpensesModal } from "../modals/PocketExpensesModal";
import { PocketFormModal } from "../modals/PocketFormModal";
import { attachTwoTapConfirm } from "../modals/confirmTap";
import { watchKeyboard } from "../modals/keyboardLayout";
import {
  attachKeyboardSafeFocus,
  attachMoneyMathInput,
  attachMoneyShorthand
} from "../modals/moneyInput";
import { attachDragReorder } from "./dragReorder";
import {
  CURRENCY_POSITION_OPTIONS,
  DECIMAL_DISPLAY_OPTIONS,
  type FinPlansSettingKey,
  NUMBER_GROUPING_OPTIONS,
  TIME_FORMAT_OPTIONS
} from "../settings";
import type { VaultStore } from "../storage/vaultStore";
import {
  type ExpenseMapView,
  type FinPlansSettings,
  type Fund,
  type FundSummary,
  type FundsConfig,
  type MinorUnits,
  type MoneyFormatOptions,
  type MonthBudgetSummary,
  type MonthlyPlan,
  OTHERS_CATEGORY_ID,
  type Pocket,
  type PocketSummary
} from "../types";

export const VIEW_TYPE_FINPLANS = "finplans-view";

type ReturnRoute = { kind: "home" } | { kind: "month"; month: string };
type PrimaryTab = "budget" | "funds" | "recurring" | "history" | "settings";

type ViewRoute =
  | { kind: "home" }
  | { kind: "setup"; initialMonth?: string; fromMonths?: boolean }
  | { kind: "recurring" }
  | { kind: "funds" }
  | { kind: "expenses"; month: string; returnTo: ReturnRoute }
  | { kind: "months-list" }
  | { kind: "month"; month: string }
  | { kind: "settings" };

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

interface ActiveMonthContext {
  plan: MonthlyPlan;
  summary: MonthBudgetSummary;
  currentMonth: string;
  returnRoute: ReturnRoute;
}

/**
 * Main FinPlans ItemView hosting:
 * - Start-of-month / Plan-month setup (with selectable Month + Year & duplicate guard)
 * - Monthly workspace (month stepper, filter pill, hero remaining card, quick-log pocket cards)
 * - See expenses / breakdown feed
 * - Global Funds manager
 * - Recurring templates manager
 * - History browser (Upcoming / Current / Past outcomes + FAB to plan a month)
 * - In-view Settings synced with Obsidian's plugin settings tab
 * - Persistent 5-tab docked bottom navigation bar
 */
export class FinPlansView extends ItemView {
  private route: ViewRoute = { kind: "home" };
  private lastBudgetRoute: ReturnRoute = { kind: "home" };
  private pocketFilter: PocketFilter = "all";
  private setupDraft: SetupDraft | null = null;
  private renderGeneration = 0;
  private lastRouteKey = "";
  private savedScrollTop = 0;
  private pendingHighlightPocketId: string | null = null;
  private pendingHighlightFundId: string | null = null;
  private selectedExpensesPocketIds: string[] | null = null;
  private selectedExpensesCategoryIds: string[] | null = null;
  private expensesSearchQuery = "";
  private activeMonthContext: ActiveMonthContext | null = null;
  private setupRefreshHandler: (() => void) | null = null;
  private stopKeyboardWatch: (() => void) | null = null;
  private treemapResizeObserver: ResizeObserver | null = null;
  private activeDragCleanup: (() => void) | null = null;
  private isDragging = false;
  private suppressExternalRefreshUntil = 0;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly store: VaultStore,
    private readonly onUpdateSetting: (
      key: FinPlansSettingKey,
      value: unknown,
      excludeLeaf?: WorkspaceLeaf
    ) => Promise<void>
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

  onPaneMenu(menu: Menu, source: string): void {
    super.onPaneMenu(menu, source);

    if (this.activeMonthContext) {
      const { plan, summary, currentMonth, returnRoute } = this.activeMonthContext;
      menu.addSeparator();
      this.addMonthMenuItems(menu, plan, summary, currentMonth, returnRoute);
      return;
    }

    if (this.setupRefreshHandler) {
      const onRefresh = this.setupRefreshHandler;
      menu.addSeparator();
      menu.addItem((item) => {
        item
          .setTitle("Refresh template")
          .setIcon("refresh-cw")
          .onClick(onRefresh);
      });
    }
  }

  async onOpen(): Promise<void> {
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = watchKeyboard(this.contentEl);
    await this.render();
  }

  async onClose(): Promise<void> {
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = null;
    this.activeDragCleanup?.();
    this.activeDragCleanup = null;
    this.isDragging = false;
    this.treemapResizeObserver?.disconnect();
    this.treemapResizeObserver = null;
    this.contentEl.empty();
  }

  private isDesktopEnv(el: HTMLElement): boolean {
    return !Platform.isMobile && !el.doc.body.hasClass("is-mobile");
  }

  async refresh(source: "external" | "settings" = "external"): Promise<void> {
    const activeEl = this.contentEl.doc.activeElement;
    if (
      source === "settings" &&
      this.route.kind === "settings" &&
      isHTMLInputElement(activeEl) &&
      activeEl.type === "text" &&
      this.contentEl.contains(activeEl)
    ) {
      return;
    }

    if (source === "external") {
      if (this.isDragging || Date.now() < this.suppressExternalRefreshUntil) {
        return;
      }
      if (
        (isHTMLInputElement(activeEl) ||
          isHTMLTextAreaElement(activeEl) ||
          isHTMLSelectElement(activeEl)) &&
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

  private createViewShell(
    container: HTMLElement,
    extraRootClass?: string
  ): { stage: HTMLElement; scroll: HTMLElement; root: HTMLElement } {
    this.activeDragCleanup?.();
    this.activeDragCleanup = null;
    this.isDragging = false;
    this.treemapResizeObserver?.disconnect();
    this.treemapResizeObserver = null;
    const key = this.routeKey();
    const oldScroll = container.querySelector(".finplans-scroll");
    this.savedScrollTop =
      isHTMLElement(oldScroll) && key === this.lastRouteKey
        ? oldScroll.scrollTop
        : 0;
    this.lastRouteKey = key;
    container.empty();
    const stage = container.createDiv({ cls: "finplans-stage" });
    const scroll = stage.createDiv({ cls: "finplans-scroll" });
    const rootCls = extraRootClass ? `finplans-root ${extraRootClass}` : "finplans-root";
    const root = scroll.createEl("main", { cls: rootCls });
    return { stage, scroll, root };
  }

  private renderFab(stage: HTMLElement, ariaLabel: string, onClick: () => void): void {
    const fab = stage.createEl("button", {
      cls: "finplans-fab mod-cta",
      attr: {
        type: "button",
        "aria-label": ariaLabel
      }
    });
    setIcon(fab, "plus");
    fab.addEventListener("click", onClick);
  }

  private renderNativeAddButton(
    parent: HTMLElement,
    label: string,
    ariaLabel: string,
    onClick: () => void,
    extraClass?: string
  ): void {
    const btn = parent.createEl("button", {
      cls: extraClass
        ? `finplans-native-add-btn mod-cta ${extraClass}`
        : "finplans-native-add-btn mod-cta",
      attr: {
        type: "button",
        "aria-label": ariaLabel
      }
    });
    const iconWrap = btn.createSpan({
      cls: "finplans-btn-icon",
      attr: { "aria-hidden": "true" }
    });
    setIcon(iconWrap, "plus");
    btn.createSpan({ text: label });
    btn.addEventListener("click", onClick);
  }

  private renderBottomNav(container: HTMLElement, activeTab: PrimaryTab): void {
    const nav = container.createEl("nav", {
      cls: "finplans-bottom-nav",
      attr: { "aria-label": "FinPlans" }
    });
    if (this.isDesktopEnv(container) && container.firstChild && container.firstChild !== nav) {
      container.insertBefore(nav, container.firstChild);
    }
    const inner = nav.createDiv({ cls: "finplans-bottom-nav-inner" });

    const tabs: Array<{
      id: PrimaryTab;
      label: string;
      icon: string;
      onSelect: () => void;
    }> = [
      {
        id: "budget",
        label: "Budget",
        icon: "wallet",
        onSelect: () => {
          if (this.route.kind === "month" || this.route.kind === "expenses") {
            this.pocketFilter = "all";
            this.route = { kind: "home" };
          } else {
            this.route = this.lastBudgetRoute;
          }
          void this.render();
        }
      },
      {
        id: "funds",
        label: "Funds",
        icon: ICON_FUNDS_CHEST,
        onSelect: () => {
          this.route = { kind: "funds" };
          void this.render();
        }
      },
      {
        id: "recurring",
        label: "Recurring",
        icon: "repeat",
        onSelect: () => {
          this.route = { kind: "recurring" };
          void this.render();
        }
      },
      {
        id: "history",
        label: "History",
        icon: "calendar",
        onSelect: () => {
          this.route = { kind: "months-list" };
          void this.render();
        }
      },
      {
        id: "settings",
        label: "Settings",
        icon: "sliders-horizontal",
        onSelect: () => {
          this.route = { kind: "settings" };
          void this.render();
        }
      }
    ];

    for (const tab of tabs) {
      const isActive = tab.id === activeTab;
      const btn = inner.createEl("button", {
        cls: isActive ? "finplans-nav-item is-active" : "finplans-nav-item",
        attr: {
          type: "button",
          ...(isActive ? { "aria-current": "page" } : {})
        }
      });
      const iconWrap = btn.createSpan({
        cls: "finplans-nav-icon",
        attr: { "aria-hidden": "true" }
      });
      setIcon(iconWrap, tab.icon);
      btn.createSpan({ cls: "finplans-nav-label", text: tab.label });
      btn.addEventListener("click", tab.onSelect);
    }
  }

  private async render(): Promise<void> {
    const gen = ++this.renderGeneration;
    await this.renderRoute(gen);
    if (gen !== this.renderGeneration) {
      return;
    }
    const scroll = this.contentEl.querySelector(".finplans-scroll");
    if (isHTMLElement(scroll)) {
      scroll.scrollTop = this.savedScrollTop;
    }
  }

  private async renderRoute(gen: number): Promise<void> {
    const container = this.contentEl;
    container.addClass("finplans-container");

    this.activeMonthContext = null;
    this.setupRefreshHandler = null;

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
        this.lastBudgetRoute = { kind: "home" };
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
      await this.renderRecurringView(container, gen);
      return;
    }

    if (this.route.kind === "funds") {
      await this.renderFundsView(container, gen);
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

    if (this.route.kind === "settings") {
      this.renderSettingsView(container);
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
    this.setupRefreshHandler = () => {
      void this.refreshSetupDraftFromRecurring(draft);
    };

    const exactFormat = this.store.getMoneyFormatOptions(false);
    const sym = exactFormat.currencySymbol;
    const existingMonths = this.store.listAvailableMonths();
    const existingSet = new Set(existingMonths);
    const currentMonth = getCurrentMonthKey();

    const { root } = this.createViewShell(container, "finplans-root-setup finplans-root-reading");

    const topBar = root.createEl("header", { cls: "finplans-page-header" });
    if (fromMonths) {
      const backWrap = topBar.createDiv({ cls: "finplans-back-header" });
      const backBtn = backWrap.createEl("button", {
        cls: "finplans-circle-btn",
        attr: {
          type: "button",
          "aria-label": "Back to history"
        }
      });
      setIcon(backBtn, "arrow-left");
      backBtn.addEventListener("click", () => {
        this.setupDraft = null;
        this.route = { kind: "months-list" };
        void this.render();
      });
      const titleGroup = backWrap.createDiv({ cls: "finplans-title-group" });
      titleGroup.createEl("h1", {
        cls: "finplans-page-title",
        text: "Plan new month"
      });
      titleGroup.createEl("p", {
        cls: "finplans-page-subtitle",
        text: "Fresh month with zero rollover"
      });
    } else {
      const titleGroup = topBar.createDiv({ cls: "finplans-title-group" });
      titleGroup.createEl("h1", {
        cls: "finplans-page-title",
        text: `Set up ${formatMonthLabel(draft.month)}`
      });
      titleGroup.createEl("p", {
        cls: "finplans-page-subtitle",
        text: "Fresh month with zero rollover"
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

    if (!fromMonths) {
      this.renderBottomNav(container, "budget");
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

    attachMoneyMathInput(incomeEl, {
      currencySymbol: sym,
      moneyFormat: exactFormat,
      allowZero: true,
      showStandalonePreview: true,
      onChange: () => {
        draft.incomeInput = incomeEl.value;
        updatePreview();
      }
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
          this.pocketFilter = "all";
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

  private addMonthMenuItems(
    menu: Menu,
    plan: MonthlyPlan,
    summary: MonthBudgetSummary,
    currentMonth: string,
    returnRoute: ReturnRoute
  ): void {
    menu.addItem((item) => {
      item
        .setTitle("See expenses")
        .setIcon("list")
        .onClick(() => {
          this.resetExpensesFilters();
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
              this.pocketFilter = "all";
              this.route = plan.month === currentMonth
                ? { kind: "home" }
                : { kind: "months-list" };
              await this.render();
            }
          }).open();
        });
    });
  }

  private openFilterMenu(evt: MouseEvent): void {
    const menu = new Menu();
    for (const option of POCKET_FILTER_OPTIONS) {
      menu.addItem((item) => {
        item
          .setTitle(option.label)
          .setChecked(option.id === this.pocketFilter)
          .onClick(() => {
            if (this.pocketFilter !== option.id) {
              this.pocketFilter = option.id;
              void this.render();
            }
          });
      });
    }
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

  private resetExpensesFilters(): void {
    this.selectedExpensesPocketIds = null;
    this.selectedExpensesCategoryIds = null;
    this.expensesSearchQuery = "";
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
    const returnRoute: ReturnRoute = plan.month === currentMonth
      ? { kind: "home" }
      : { kind: "month", month: plan.month };

    this.lastBudgetRoute = returnRoute;
    this.activeMonthContext = { plan, summary, currentMonth, returnRoute };

    const { stage, scroll, root } = this.createViewShell(container, "finplans-root-has-fab finplans-root-wide");

    if (monthKind !== "current") {
      const bannerCls = monthKind === "upcoming"
        ? "finplans-past-banner is-upcoming"
        : "finplans-past-banner";
      const banner = root.createDiv({ cls: bannerCls });
      banner.createSpan({
        cls: "finplans-past-banner-text",
        text: monthKind === "upcoming"
          ? "Upcoming month"
          : "Past month"
      });
      const currentBtn = banner.createEl("button", {
        cls: "finplans-chip-btn",
        text: "Current month",
        attr: { type: "button" }
      });
      currentBtn.addEventListener("click", () => {
        this.pocketFilter = "all";
        this.route = { kind: "home" };
        void this.render();
      });
    }

    // Month stepper header + Filter pill
    const header = root.createEl("header", { cls: "finplans-month-header" });
    const stepper = header.createDiv({ cls: "finplans-month-stepper" });

    const adjacent = getAdjacentMonthKeys(this.store.listAvailableMonths(), plan.month);

    const prevBtn = stepper.createEl("button", {
      cls: "finplans-circle-btn",
      attr: {
        type: "button",
        "aria-label": "Previous month"
      }
    });
    setIcon(prevBtn, "chevron-left");
    prevBtn.disabled = adjacent.prev === null;
    if (adjacent.prev !== null) {
      const prevMonth = adjacent.prev;
      prevBtn.addEventListener("click", () => {
        this.pocketFilter = "all";
        this.route = prevMonth === currentMonth
          ? { kind: "home" }
          : { kind: "month", month: prevMonth };
        void this.render();
      });
    }

    stepper.createEl("h1", {
      cls: "finplans-month-title",
      text: formatMonthLabel(plan.month)
    });

    const nextBtn = stepper.createEl("button", {
      cls: "finplans-circle-btn",
      attr: {
        type: "button",
        "aria-label": "Next month"
      }
    });
    setIcon(nextBtn, "chevron-right");
    nextBtn.disabled = adjacent.next === null;
    if (adjacent.next !== null) {
      const nextMonth = adjacent.next;
      nextBtn.addEventListener("click", () => {
        this.pocketFilter = "all";
        this.route = nextMonth === currentMonth
          ? { kind: "home" }
          : { kind: "month", month: nextMonth };
        void this.render();
      });
    }

    const openAddPocket = (): void => {
      new PocketFormModal(this.app, sym, {
        mode: "add-month-pocket",
        title: "Add pocket",
        allowRecurringToggle: !isPastMonth,
        onSubmit: async (name, amount, makeRecurring) => {
          await this.store.addPocket(plan.month, name, amount, makeRecurring);
          await this.render();
        }
      }).open();
    };

    const headerActions = header.createDiv({ cls: "finplans-month-header-actions" });

    const activeFilterOpt = POCKET_FILTER_OPTIONS.find((opt) => opt.id === this.pocketFilter);
    const isFiltered = this.pocketFilter !== "all";
    const filterLabel = isFiltered && activeFilterOpt ? activeFilterOpt.label : "Filter";
    const filterBtn = headerActions.createEl("button", {
      cls: isFiltered ? "finplans-filter-btn is-active" : "finplans-filter-btn",
      attr: {
        type: "button",
        "aria-label": isFiltered ? `Filter pockets (${filterLabel})` : "Filter pockets"
      }
    });
    const filterIcon = filterBtn.createSpan({
      cls: "finplans-btn-icon",
      attr: { "aria-hidden": "true" }
    });
    setIcon(filterIcon, "list-filter");
    filterBtn.createSpan({ text: filterLabel });
    filterBtn.addEventListener("click", (evt) => {
      this.openFilterMenu(evt);
    });

    this.renderNativeAddButton(
      headerActions,
      "Add pocket",
      "Add pocket",
      openAddPocket,
      "finplans-desktop-add-btn"
    );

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

    // Summary section: full-width hero Remaining card + 2-column Income/Unallocated row
    const summarySection = root.createEl("section", { cls: "finplans-summary-section" });

    const heroCard = summarySection.createEl("button", {
      cls: "finplans-hero-card",
      attr: {
        type: "button",
        "aria-label": "See all expenses for this month"
      }
    });
    const heroTop = heroCard.createDiv({ cls: "finplans-hero-top" });
    const heroLeft = heroTop.createDiv({ cls: "finplans-hero-main" });
    heroLeft.createSpan({ cls: "finplans-card-label", text: "Remaining to spend" });
    const heroValRow = heroLeft.createDiv({ cls: "finplans-hero-value-row" });
    heroValRow.createSpan({
      cls: summary.totalRemaining < 0
        ? "finplans-hero-value is-negative"
        : "finplans-hero-value",
      text: formatMoney(summary.totalRemaining, cardFormat)
    });
    if (summary.totalRemaining < 0) {
      heroValRow.createSpan({
        cls: "finplans-status-pill is-error",
        text: "Over"
      });
    }

    const breakdownPill = heroTop.createSpan({ cls: "finplans-breakdown-pill" });
    const breakdownIcon = breakdownPill.createSpan({
      cls: "finplans-btn-icon",
      attr: { "aria-hidden": "true" }
    });
    setIcon(breakdownIcon, "list");
    breakdownPill.createSpan({ text: "Breakdown" });

    const heroProgress = computeSpendProgress(summary.totalSpent, summary.totalAllocated);
    const heroProgressWrap = heroCard.createDiv({ cls: "finplans-hero-progress" });
    if (settings.showProgressBars) {
      heroProgressWrap.createEl("progress", {
        cls: heroProgress.isOverspent ? "finplans-progress is-overspent" : "finplans-progress",
        attr: {
          max: "100",
          value: String(heroProgress.spentPercent),
          "aria-label": "Total budget spent"
        }
      });
    }
    const heroCaptions = heroProgressWrap.createDiv({ cls: "finplans-hero-captions" });
    heroCaptions.createSpan({ text: `Spent ${formatMoney(summary.totalSpent, cardFormat)}` });
    heroCaptions.createSpan({
      cls: heroProgress.isOverspent ? "is-negative" : "",
      text: heroProgress.remainingPercentLabel
    });

    heroCard.addEventListener("click", () => {
      this.resetExpensesFilters();
      this.route = { kind: "expenses", month: plan.month, returnTo: returnRoute };
      void this.render();
    });

    // 2-column row: Income & Unallocated
    const pairRow = summarySection.createDiv({ cls: "finplans-summary-pair" });

    const incomeCard = pairRow.createEl("button", {
      cls: "finplans-mini-card",
      attr: {
        type: "button",
        "aria-label": "Manage monthly income"
      }
    });
    const incomeContent = incomeCard.createDiv({ cls: "finplans-mini-content" });
    incomeContent.createDiv({ cls: "finplans-card-label", text: "Income" });
    incomeContent.createDiv({
      cls: "finplans-mini-value",
      text: formatMoney(summary.totalIncome, cardFormat)
    });
    const incomeBadge = incomeCard.createSpan({
      cls: "finplans-mini-badge is-accent",
      attr: { "aria-hidden": "true" }
    });
    setIcon(incomeBadge, "plus");
    incomeCard.addEventListener("click", () => {
      openIncomeModal("add");
    });

    const unallocatedCard = pairRow.createEl("button", {
      cls: "finplans-mini-card",
      attr: {
        type: "button",
        "aria-label": "Move unallocated income to a fund"
      }
    });
    const unallocatedContent = unallocatedCard.createDiv({ cls: "finplans-mini-content" });
    unallocatedContent.createDiv({ cls: "finplans-card-label", text: "Unallocated" });
    const unallocatedCls = summary.unallocated < 0
      ? "finplans-mini-value is-negative"
      : summary.unallocated === 0
        ? "finplans-mini-value is-muted"
        : "finplans-mini-value";
    unallocatedContent.createDiv({
      cls: unallocatedCls,
      text: formatMoney(summary.unallocated, cardFormat)
    });
    const unallocatedBadge = unallocatedCard.createSpan({
      cls: "finplans-mini-badge",
      attr: { "aria-hidden": "true" }
    });
    setIcon(unallocatedBadge, "arrow-right");
    unallocatedCard.addEventListener("click", () => {
      openIncomeModal("move-to-fund");
    });

    // Expense pockets list + optional Expense map (two-column on wide desktop panes)
    const budgetBody = root.createDiv({ cls: "finplans-budget-body" });
    const pocketsColumn = budgetBody.createDiv({ cls: "finplans-budget-pockets" });

    const pocketsBar = pocketsColumn.createDiv({ cls: "finplans-native-section-bar" });
    pocketsBar.createDiv({ cls: "finplans-section-label", text: "Pockets" });
    this.renderNativeAddButton(pocketsBar, "Add pocket", "Add pocket", openAddPocket);

    const pocketsContainer = pocketsColumn.createEl("section", { cls: "finplans-pocket-list" });
    const filteredPockets = filterPocketSummaries(summary.pockets, this.pocketFilter);
    const orderedPockets = settings.fadeEmptyPockets
      ? orderPocketSummaries(filteredPockets)
      : filteredPockets;

    if (summary.pockets.length === 0) {
      pocketsContainer.createDiv({
        cls: "finplans-empty-state",
        text: "No pockets yet. Tap + to add your first expense pocket."
      });
    } else if (orderedPockets.length === 0) {
      const emptyBox = pocketsContainer.createDiv({
        cls: "finplans-empty-state finplans-empty-action"
      });
      emptyBox.createDiv({ text: "No pockets match this filter." });
      const resetBtn = emptyBox.createEl("button", {
        cls: "finplans-chip-btn",
        text: "Show all pockets",
        attr: { type: "button" }
      });
      resetBtn.addEventListener("click", () => {
        this.pocketFilter = "all";
        void this.render();
      });
    } else {
      const dragHandle = attachDragReorder({
        listEl: pocketsContainer,
        scrollEl: scroll,
        containerEl: container,
        itemSelector: ".finplans-pocket-card",
        ignoreSelector: ".finplans-card-actions, button, input, select, a",
        onDragStateChange: (dragging) => {
          this.isDragging = dragging;
        },
        onCommitOrder: async (_zone, orderedIds) => {
          this.suppressExternalRefreshUntil = Date.now() + 700;
          try {
            const updatedPlan = await this.store.reorderMonthPockets(plan.month, orderedIds);
            if (this.activeMonthContext && this.activeMonthContext.plan.month === plan.month) {
              const summaryById = new Map(
                this.activeMonthContext.summary.pockets.map((ps) => [ps.pocket.id, ps])
              );
              const reorderedSummaries: PocketSummary[] = [];
              for (const p of updatedPlan.pockets) {
                const existing = summaryById.get(p.id);
                if (existing) {
                  reorderedSummaries.push(existing);
                }
              }
              this.activeMonthContext = {
                ...this.activeMonthContext,
                plan: updatedPlan,
                summary: {
                  ...this.activeMonthContext.summary,
                  pockets: reorderedSummaries
                }
              };
            }
          } catch (err) {
            new Notice(err instanceof Error ? err.message : "Failed to reorder pockets.");
            await this.render();
          }
        }
      });
      this.activeDragCleanup = dragHandle.destroy;

      for (const pocketSummary of orderedPockets) {
        const dragZone = settings.fadeEmptyPockets
          ? (pocketSummary.remaining === 0 ? "depleted" : "active")
          : "all";
        this.renderPocketCard(
          pocketsContainer,
          plan.month,
          pocketSummary,
          cardFormat,
          exactFormat,
          settings,
          isPastMonth,
          dragZone,
          dragHandle.wasRecentlyDragged
        );
      }
    }

    const hasExpenseMap = this.renderExpenseMap(
      budgetBody,
      plan.month,
      summary,
      cardFormat,
      exactFormat,
      settings,
      returnRoute
    );
    if (hasExpenseMap) {
      budgetBody.addClass("has-expense-map");
    }

    this.renderFab(stage, "Add pocket", openAddPocket);

    this.renderBottomNav(container, "budget");
  }

  /** Proportional treemap of this month's spending with a Categories / Pockets toggle. */
  private renderExpenseMap(
    root: HTMLElement,
    month: string,
    summary: MonthBudgetSummary,
    _cardFormat: MoneyFormatOptions,
    exactFormat: MoneyFormatOptions,
    settings: FinPlansSettings,
    returnRoute: ReturnRoute
  ): boolean {
    const categories = normalizeExpenseCategories(settings.expenseCategories);
    const categoryInputs = aggregateExpensesByCategory(
      summary.pockets.flatMap((p) => p.expenses),
      categories
    );
    const pocketInputs = summary.pockets
      .filter((item) => item.spent > 0)
      .map((item) => ({
        id: item.pocket.id,
        name: item.pocket.name,
        value: item.spent
      }));

    if (categoryInputs.length === 0 && pocketInputs.length === 0) {
      return false;
    }

    const isDesktop = this.isDesktopEnv(root);
    const compactFormat: MoneyFormatOptions = { ...exactFormat, compact: true };
    let activeView: ExpenseMapView = settings.expenseMapView === "pockets"
      ? "pockets"
      : "categories";
    let selectedTileId: string | null = null;
    let hoveredTileId: string | null = null;
    interface TileDetailEntry {
      main: string;
      sub: string | null;
      drillKind: ExpenseMapView;
      drillIds: string[];
    }
    const tileDetails = new Map<string, TileDetailEntry>();

    const section = root.createEl("section", { cls: "finplans-expense-map" });
    const header = section.createDiv({ cls: "finplans-expense-map-header" });
    const heading = header.createDiv({ cls: "finplans-expense-map-heading" });
    heading.createEl("h2", { cls: "finplans-expense-map-title", text: "Expense map" });

    const parsed = parseMonthKey(month);
    const monthName = parsed ? MONTH_NAMES[parsed.monthIndex] : undefined;
    const shortMonth = parsed && monthName
      ? `${monthName.slice(0, 3)} ${parsed.year}`
      : formatMonthLabel(month);
    const metaEl = heading.createEl("p", {
      cls: "finplans-expense-map-meta"
    });

    const toggleGroup = header.createDiv({
      cls: "finplans-expense-map-toggle",
      attr: { role: "group", "aria-label": "Group expenses by" }
    });
    const catBtn = toggleGroup.createEl("button", {
      cls: "finplans-expense-map-toggle-btn",
      text: "Categories",
      attr: { type: "button" }
    });
    const pocBtn = toggleGroup.createEl("button", {
      cls: "finplans-expense-map-toggle-btn",
      text: "Pockets",
      attr: { type: "button" }
    });

    const map = section.createDiv({
      cls: "finplans-treemap",
      attr: { role: "list" }
    });

    const detailEl = section.createDiv({
      cls: isDesktop ? "finplans-treemap-detail is-placeholder" : "finplans-treemap-detail is-empty",
      attr: { "aria-live": "polite" }
    });

    const tileButtons = new Map<string, HTMLButtonElement>();

    const openTileExpenses = (entry: TileDetailEntry): void => {
      if (entry.drillIds.length === 0) {
        return;
      }
      this.expensesSearchQuery = "";
      if (entry.drillKind === "categories") {
        this.selectedExpensesCategoryIds = [...entry.drillIds];
        this.selectedExpensesPocketIds = null;
      } else {
        this.selectedExpensesPocketIds = [...entry.drillIds];
        this.selectedExpensesCategoryIds = null;
      }
      this.route = { kind: "expenses", month, returnTo: returnRoute };
      void this.render();
    };

    const syncDetail = (): void => {
      for (const [id, btn] of tileButtons.entries()) {
        const selected = id === selectedTileId;
        btn.toggleClass("is-selected", selected);
        btn.setAttr("aria-pressed", selected ? "true" : "false");
      }
      const activeId = hoveredTileId ?? selectedTileId;
      const entry = activeId ? tileDetails.get(activeId) : undefined;
      detailEl.empty();
      if (entry) {
        const textWrap = detailEl.createDiv({ cls: "finplans-treemap-detail-text" });
        textWrap.createDiv({ cls: "finplans-treemap-detail-main", text: entry.main });
        if (entry.sub) {
          textWrap.createDiv({ cls: "finplans-treemap-detail-sub", text: entry.sub });
        }
        if (selectedTileId !== null && activeId === selectedTileId && entry.drillIds.length > 0) {
          const actionBtn = detailEl.createEl("button", {
            cls: "finplans-treemap-action-btn",
            attr: { type: "button" }
          });
          actionBtn.createSpan({ text: "View expenses" });
          const arrowIcon = actionBtn.createSpan({
            cls: "finplans-btn-icon",
            attr: { "aria-hidden": "true" }
          });
          setIcon(arrowIcon, "arrow-right");
          actionBtn.addEventListener("click", () => {
            openTileExpenses(entry);
          });
        }
        detailEl.removeClass("is-empty");
        detailEl.removeClass("is-placeholder");
      } else if (isDesktop) {
        detailEl.createDiv({
          cls: "finplans-treemap-detail-sub",
          text: "Hover or click a tile for details"
        });
        detailEl.removeClass("is-empty");
        detailEl.addClass("is-placeholder");
      } else {
        detailEl.removeClass("is-placeholder");
        detailEl.addClass("is-empty");
      }
    };

    const syncToggle = (): void => {
      const isCat = activeView === "categories";
      catBtn.toggleClass("is-active", isCat);
      catBtn.setAttr("aria-pressed", isCat ? "true" : "false");
      pocBtn.toggleClass("is-active", !isCat);
      pocBtn.setAttr("aria-pressed", !isCat ? "true" : "false");
    };

    let lastSizeBucket = "";
    const readDesktopBoxOptions = (): {
      refWidth?: number;
      refHeight?: number;
    } => {
      if (!isDesktop) {
        return {};
      }
      const w = map.clientWidth;
      const h = map.clientHeight;
      if (w >= 200 && h >= 140) {
        return { refWidth: w, refHeight: h };
      }
      return {};
    };

    const renderTreemap = (preserveSelection = false): void => {
      map.empty();
      tileButtons.clear();
      tileDetails.clear();
      if (!preserveSelection) {
        selectedTileId = null;
        hoveredTileId = null;
      }

      const desktopDims = readDesktopBoxOptions();
      const result = activeView === "categories"
        ? buildExpenseTreemap(categoryInputs, {
            otherId: OTHERS_CATEGORY_ID,
            otherLabel: "Others",
            ...desktopDims
          })
        : buildExpenseTreemap(pocketInputs, desktopDims);

      metaEl.setText(`${shortMonth} · ${formatMoney(result.total, exactFormat)}`);

      map.setAttr(
        "aria-label",
        activeView === "categories"
          ? "Share of monthly spending by category"
          : "Share of monthly spending by pocket"
      );

      for (const tile of result.tiles) {
        const exactAmount = formatMoney(tile.value, exactFormat);
        const includedSuffix = tile.mergedNames.length > 0
          ? ` (incl. ${tile.mergedNames.join(", ")})`
          : "";
        const mainSummary = `${tile.name}: ${tile.percentLabel} · ${exactAmount}`;
        let breakdownSummary: string | null = null;
        if (tile.mergedItems.length > 0) {
          const parts: string[] = [];
          if (tile.directOtherValue > 0) {
            parts.push(`Uncategorized ${formatMoney(tile.directOtherValue, exactFormat)}`);
          }
          for (const absorbed of tile.mergedItems) {
            parts.push(`${absorbed.name} ${formatMoney(absorbed.value, exactFormat)}`);
          }
          breakdownSummary = parts.join(" · ");
        }
        const drillIds = activeView === "categories"
          ? tile.isOther
            ? [OTHERS_CATEGORY_ID, ...tile.mergedItems.map((m) => m.id)]
            : [tile.id]
          : tile.isOther
            ? tile.mergedItems.map((m) => m.id)
            : [tile.id];
        const detailEntry: TileDetailEntry = {
          main: mainSummary,
          sub: breakdownSummary,
          drillKind: activeView,
          drillIds
        };
        tileDetails.set(tile.id, detailEntry);

        const cell = map.createDiv({
          cls: "finplans-treemap-cell",
          attr: { role: "listitem" }
        });
        cell.setCssProps({
          "--tile-x": `${tile.x}%`,
          "--tile-y": `${tile.y}%`,
          "--tile-w": `${tile.w}%`,
          "--tile-h": `${tile.h}%`
        });

        const tone = tile.isOther ? "other" : String(tile.rank % 6);
        const tileClasses = ["finplans-treemap-tile", `is-${tile.size}`, `tone-${tone}`];
        if (tile.wide) {
          tileClasses.push("is-wide");
        }
        const block = cell.createEl("button", {
          cls: tileClasses.join(" "),
          attr: {
            type: "button",
            title: `${mainSummary}${includedSuffix}`,
            "aria-label": `${tile.name}, ${tile.percentLabel}, ${exactAmount}${includedSuffix}`,
            "aria-pressed": "false"
          }
        });
        tileButtons.set(tile.id, block);
        if (isDesktop) {
          block.addEventListener("pointerenter", (evt) => {
            if (evt.pointerType === "mouse") {
              hoveredTileId = tile.id;
              syncDetail();
            }
          });
          block.addEventListener("pointerleave", (evt) => {
            if (evt.pointerType === "mouse" && hoveredTileId === tile.id) {
              hoveredTileId = null;
              syncDetail();
            }
          });
          block.addEventListener("dblclick", () => {
            openTileExpenses(detailEntry);
          });
        }
        block.addEventListener("click", () => {
          selectedTileId = selectedTileId === tile.id ? null : tile.id;
          syncDetail();
        });

        if (tile.size === "xs") {
          continue;
        }

        block.createSpan({ cls: "finplans-treemap-name", text: tile.name });
        const figures = block.createDiv({ cls: "finplans-treemap-figures" });
        figures.createDiv({ cls: "finplans-treemap-percent", text: tile.percentLabel });
        if (tile.size === "lg") {
          figures.createDiv({ cls: "finplans-treemap-amount", text: exactAmount });
        } else if (tile.size === "md") {
          figures.createDiv({
            cls: "finplans-treemap-amount",
            text: formatMoney(tile.value, compactFormat)
          });
        }
      }

      if (selectedTileId && !tileDetails.has(selectedTileId)) {
        selectedTileId = null;
      }
      if (hoveredTileId && !tileDetails.has(hoveredTileId)) {
        hoveredTileId = null;
      }
      syncDetail();
    };

    if (isDesktop) {
      map.addEventListener("pointerleave", (evt) => {
        if (evt.pointerType === "mouse" && hoveredTileId !== null) {
          hoveredTileId = null;
          syncDetail();
        }
      });
    }

    const setActiveView = (next: ExpenseMapView): void => {
      if (activeView === next) {
        return;
      }
      activeView = next;
      syncToggle();
      renderTreemap();
      void this.onUpdateSetting("expenseMapView", activeView, this.leaf);
    };

    catBtn.addEventListener("click", () => {
      setActiveView("categories");
    });
    pocBtn.addEventListener("click", () => {
      setActiveView("pockets");
    });

    syncToggle();
    renderTreemap();

    const resizeObserverCtor = (
      map.win as Window & { ResizeObserver?: typeof ResizeObserver }
    ).ResizeObserver;
    if (isDesktop && typeof resizeObserverCtor === "function") {
      const updateBucket = (): string =>
        `${Math.round(map.clientWidth / 24)}x${Math.round(map.clientHeight / 24)}`;
      lastSizeBucket = updateBucket();
      const observer = new resizeObserverCtor(() => {
        if (!map.isConnected || map.clientWidth < 200 || map.clientHeight < 140) {
          return;
        }
        const nextBucket = updateBucket();
        if (nextBucket !== lastSizeBucket) {
          lastSizeBucket = nextBucket;
          renderTreemap(true);
        }
      });
      observer.observe(map);
      this.treemapResizeObserver = observer;
    }

    return true;
  }

  private renderPocketCard(
    listEl: HTMLElement,
    month: string,
    summary: PocketSummary,
    cardFormat: MoneyFormatOptions,
    exactFormat: MoneyFormatOptions,
    settings: FinPlansSettings,
    isPastMonth: boolean,
    dragZone: string,
    wasRecentlyDragged: () => boolean
  ): void {
    const isDepleted = settings.fadeEmptyPockets && summary.remaining === 0;
    const isOverspent = summary.remaining < 0;
    const classes = ["finplans-pocket-card"];
    if (isDepleted) {
      classes.push("is-depleted");
    }
    if (isOverspent) {
      classes.push("is-overspent");
    }
    if (this.pendingHighlightPocketId === summary.pocket.id) {
      classes.push("is-just-updated");
      this.pendingHighlightPocketId = null;
    }

    const card = listEl.createEl("article", {
      cls: classes.join(" "),
      attr: {
        role: "button",
        tabindex: "0",
        "data-drag-id": summary.pocket.id,
        "data-drag-zone": dragZone,
        "aria-label": `${summary.pocket.name}, ${isOverspent ? "over by" : "remaining"} ${formatMoney(Math.abs(summary.remaining), cardFormat)}`
      }
    });

    const openPrimaryModal = (): void => {
      new PocketActionModal(
        this.app,
        summary,
        exactFormat,
        {
          onAddExpense: async (amount, note, category) => {
            await this.store.addExpense(month, summary.pocket, amount, note, category);
            this.pendingHighlightPocketId = summary.pocket.id;
            await this.render();
          },
          onChangeSize: async (newAmount) => {
            await this.store.updatePocketSize(month, summary.pocket.id, newAmount);
            this.pendingHighlightPocketId = summary.pocket.id;
            await this.render();
          },
          onOpenOptions: (evt, closeModal) => {
            this.openPocketContextMenu(
              { x: evt.clientX, y: evt.clientY },
              month,
              summary,
              exactFormat,
              settings,
              isPastMonth,
              closeModal
            );
          }
        },
        normalizeExpenseCategories(settings.expenseCategories)
      ).open();
    };

    const isInsideQuickBtn = (target: EventTarget | null): boolean =>
      isElement(target) &&
      target.closest(".finplans-card-actions") !== null;

    card.addEventListener("contextmenu", (evt) => {
      evt.preventDefault();
      if (this.isDesktopEnv(card)) {
        this.openPocketContextMenu(
          { x: evt.clientX, y: evt.clientY },
          month,
          summary,
          exactFormat,
          settings,
          isPastMonth
        );
      }
    });

    card.addEventListener("click", (evt) => {
      if (isInsideQuickBtn(evt.target)) {
        return;
      }
      if (wasRecentlyDragged()) {
        return;
      }
      openPrimaryModal();
    });
    card.addEventListener("keydown", (evt) => {
      if (isInsideQuickBtn(evt.target)) {
        return;
      }
      if (evt.key === "Enter") {
        evt.preventDefault();
        openPrimaryModal();
      } else if (evt.key === " ") {
        evt.preventDefault();
      }
    });
    card.addEventListener("keyup", (evt) => {
      if (isInsideQuickBtn(evt.target)) {
        return;
      }
      if (evt.key === " ") {
        openPrimaryModal();
      }
    });

    // Header row: Name + recurring icon + remaining/over amount on left, quick-log + on right
    const headerRow = card.createDiv({ cls: "finplans-pocket-header" });
    const mainInfo = headerRow.createDiv({ cls: "finplans-pocket-main" });

    const titleRow = mainInfo.createDiv({ cls: "finplans-pocket-title-row" });
    titleRow.createEl("h2", { cls: "finplans-pocket-name", text: summary.pocket.name });
    if (summary.pocket.isRecurring) {
      this.renderRecurringIcon(titleRow);
    }

    const amountRow = mainInfo.createDiv({ cls: "finplans-pocket-amount-row" });
    amountRow.createSpan({
      cls: isOverspent ? "finplans-pocket-remaining is-negative" : "finplans-pocket-remaining",
      text: formatMoney(summary.remaining, cardFormat)
    });
    if (isOverspent) {
      amountRow.createSpan({ cls: "finplans-status-pill is-error", text: "Over" });
    } else {
      amountRow.createSpan({ cls: "finplans-remaining-suffix", text: "Left" });
    }

    const cardActions = headerRow.createDiv({ cls: "finplans-card-actions" });

    const moreBtn = cardActions.createEl("button", {
      cls: "finplans-card-more-btn",
      attr: {
        type: "button",
        "aria-label": `Options for ${summary.pocket.name}`
      }
    });
    setIcon(moreBtn, "more-vertical");
    moreBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      const anchor = evt.clientX === 0 && evt.clientY === 0
        ? (() => {
            const rect = moreBtn.getBoundingClientRect();
            return { x: rect.left, y: rect.bottom + 4 };
          })()
        : { x: evt.clientX, y: evt.clientY };
      this.openPocketContextMenu(anchor, month, summary, exactFormat, settings, isPastMonth);
    });
    moreBtn.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.stopPropagation();
      }
    });
    moreBtn.addEventListener("keyup", (evt) => {
      if (evt.key === " ") {
        evt.stopPropagation();
      }
    });

    const quickAddBtn = cardActions.createEl("button", {
      cls: "finplans-quick-add-btn",
      attr: {
        type: "button",
        "aria-label": `Log expense to ${summary.pocket.name}`
      }
    });
    setIcon(quickAddBtn, "plus");
    quickAddBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      openPrimaryModal();
    });
    quickAddBtn.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.stopPropagation();
      }
    });
    quickAddBtn.addEventListener("keyup", (evt) => {
      if (evt.key === " ") {
        evt.stopPropagation();
      }
    });

    if (settings.showProgressBars) {
      const progress = computeSpendProgress(summary.spent, summary.pocket.amount);
      card.createEl("progress", {
        cls: progress.isOverspent ? "finplans-progress is-overspent" : "finplans-progress",
        attr: {
          max: "100",
          value: String(progress.spentPercent),
          "aria-label": `${summary.pocket.name} spending progress`
        }
      });
    }

    card.createDiv({
      cls: "finplans-pocket-subtext",
      text: `Spent ${formatMoney(summary.spent, cardFormat)} of ${formatMoney(summary.pocket.amount, cardFormat)}`
    });
  }

  private openPocketContextMenu(
    anchor: { x: number; y: number },
    month: string,
    summary: PocketSummary,
    exactFormat: MoneyFormatOptions,
    settings: FinPlansSettings,
    isPastMonth: boolean,
    onBeforeAction?: () => void
  ): void {
    const sym = exactFormat.currencySymbol;
    const menu = new Menu();

    menu.addItem((item) => {
      item
        .setTitle("Edit pocket name")
        .setIcon("pencil")
        .onClick(() => {
          onBeforeAction?.();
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

    const allSummaries =
      this.activeMonthContext && this.activeMonthContext.plan.month === month
        ? this.activeMonthContext.summary.pockets
        : [summary];

    menu.addItem((item) => {
      item
        .setTitle("Manage expenses")
        .setIcon("list")
        .onClick(() => {
          onBeforeAction?.();
          new PocketExpensesModal(
            this.app,
            summary,
            exactFormat,
            settings.timeFormat,
            async (filePath) => {
              await this.store.deleteExpense(filePath);
              await this.render();
            },
            normalizeExpenseCategories(settings.expenseCategories),
            allSummaries,
            async (filePath, updates) => {
              const existing = summary.expenses.find((e) => e.filePath === filePath);
              const createdAt = existing?.createdAt ?? new Date().toISOString();
              const updated = await this.store.updateExpense(month, filePath, {
                pocket: updates.pocket,
                amount: updates.amount,
                note: updates.note,
                category: updates.category,
                createdAt
              });
              this.pendingHighlightPocketId = updates.pocket.id;
              await this.render();
              return updated;
            }
          ).open();
        });
    });

    if (allSummaries.length >= 2) {
      menu.addItem((item) => {
        item
          .setTitle("Move budget")
          .setIcon("arrow-left-right")
          .onClick(() => {
            onBeforeAction?.();
            new MoveBudgetModal(
              this.app,
              summary,
              allSummaries,
              exactFormat,
              async (fromPocketId, toPocketId, amount) => {
                await this.store.movePocketBudget(month, fromPocketId, toPocketId, amount);
                this.pendingHighlightPocketId = summary.pocket.id;
                new Notice(`Moved ${formatMoney(amount, exactFormat)}.`);
                await this.render();
              }
            ).open();
          });
      });
    }

    if (!isPastMonth) {
      menu.addItem((item) => {
        item
          .setTitle(summary.pocket.isRecurring ? "Remove from recurring" : "Make recurring")
          .setIcon("repeat")
          .onClick(() => {
            onBeforeAction?.();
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
          onBeforeAction?.();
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
    gen: number
  ): Promise<void> {
    const recurring = await this.store.loadRecurring();
    if (gen !== this.renderGeneration) {
      return;
    }

    const exactFormat = this.store.getMoneyFormatOptions(false);
    const sym = exactFormat.currencySymbol;
    const { stage, scroll, root } = this.createViewShell(container, "finplans-root-has-fab finplans-root-reading");

    const openAddRecurring = (): void => {
      new PocketFormModal(this.app, sym, {
        mode: "recurring-pocket",
        title: "Add recurring pocket",
        submitLabel: "Add template",
        onSubmit: async (name, amount) => {
          await this.store.addRecurringPocket(name, amount);
          await this.render();
        }
      }).open();
    };

    const header = root.createEl("header", {
      cls: "finplans-page-header finplans-page-header-row"
    });
    const headerText = header.createDiv({ cls: "finplans-page-header-text" });
    headerText.createEl("h1", {
      cls: "finplans-page-title",
      text: "Recurring"
    });
    headerText.createEl("p", {
      cls: "finplans-page-subtitle",
      text: "Pre-fills future months only."
    });
    this.renderNativeAddButton(header, "Add pocket", "Add recurring pocket", openAddRecurring);

    // Default monthly income card
    const incomeCard = root.createEl("button", {
      cls: "finplans-mini-card finplans-template-income-card",
      attr: {
        type: "button",
        "aria-label": "Edit default monthly income"
      }
    });
    const incomeContent = incomeCard.createDiv({ cls: "finplans-mini-content" });
    incomeContent.createDiv({ cls: "finplans-card-label", text: "Default monthly income" });
    incomeContent.createDiv({
      cls: "finplans-pocket-remaining",
      text: formatMoney(recurring.defaultIncome, exactFormat)
    });
    const incomeBadge = incomeCard.createSpan({
      cls: "finplans-mini-badge is-accent",
      attr: { "aria-hidden": "true" }
    });
    setIcon(incomeBadge, "pencil");
    incomeCard.addEventListener("click", () => {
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
    });

    const listSection = root.createEl("section", { cls: "finplans-section" });
    listSection.createDiv({ cls: "finplans-section-label", text: "Recurring pockets" });

    const list = listSection.createDiv({ cls: "finplans-pocket-list" });
    if (recurring.pockets.length === 0) {
      list.createDiv({
        cls: "finplans-empty-state",
        text: "No recurring pocket templates yet. Tap + to add one."
      });
    } else {
      const dragHandle = attachDragReorder({
        listEl: list,
        scrollEl: scroll,
        containerEl: container,
        itemSelector: ".finplans-template-card",
        ignoreSelector: ".finplans-circle-danger-btn, button, input, select, a",
        onDragStateChange: (dragging) => {
          this.isDragging = dragging;
        },
        onCommitOrder: async (_zone, orderedIds) => {
          this.suppressExternalRefreshUntil = Date.now() + 700;
          try {
            await this.store.reorderRecurringPockets(orderedIds);
          } catch (err) {
            new Notice(err instanceof Error ? err.message : "Failed to reorder templates.");
            await this.render();
          }
        }
      });
      this.activeDragCleanup = dragHandle.destroy;

      for (const template of recurring.pockets) {
        const row = list.createEl("article", {
          cls: "finplans-template-card",
          attr: {
            role: "button",
            tabindex: "0",
            "data-drag-id": template.id,
            "data-drag-zone": "all",
            "aria-label": `Edit ${template.name}, ${formatMoney(template.amount, exactFormat)}`
          }
        });
        row.addEventListener("contextmenu", (evt) => {
          if (!this.isDesktopEnv(row)) {
            evt.preventDefault();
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

        const isInsideDelBtn = (target: EventTarget | null): boolean =>
          isElement(target) &&
          target.closest(".finplans-circle-danger-btn") !== null;

        row.addEventListener("click", (evt) => {
          if (isInsideDelBtn(evt.target) || dragHandle.wasRecentlyDragged()) {
            return;
          }
          openEdit();
        });
        row.addEventListener("keydown", (evt) => {
          if (isInsideDelBtn(evt.target)) {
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
          if (isInsideDelBtn(evt.target)) {
            return;
          }
          if (evt.key === " ") {
            openEdit();
          }
        });

        const info = row.createDiv({ cls: "finplans-template-info" });
        info.createEl("h2", { cls: "finplans-pocket-name", text: template.name });
        info.createSpan({
          cls: "finplans-template-amount",
          text: formatMoney(template.amount, exactFormat)
        });

        const delBtn = row.createEl("button", {
          cls: "finplans-circle-danger-btn",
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
        delBtn.addEventListener("keydown", (evt) => {
          if (evt.key === "Enter" || evt.key === " ") {
            evt.stopPropagation();
          }
        });
      }
    }

    this.renderFab(stage, "Add recurring pocket", openAddRecurring);

    this.renderBottomNav(container, "recurring");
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

    const validPocketIds = new Set(plan.pockets.map((p) => p.id));
    if (this.selectedExpensesPocketIds !== null) {
      const kept = this.selectedExpensesPocketIds.filter((id) => validPocketIds.has(id));
      this.selectedExpensesPocketIds = kept.length > 0 ? kept : null;
    }

    const settings = this.store.getCurrentSettings();
    const expenseCategories = normalizeExpenseCategories(settings.expenseCategories);
    const validCatIds = new Set(expenseCategories.map((c) => c.id));
    if (this.selectedExpensesCategoryIds !== null) {
      const kept = this.selectedExpensesCategoryIds.filter((id) => validCatIds.has(id));
      this.selectedExpensesCategoryIds = kept.length > 0 ? kept : null;
    }

    const exactFormat = this.store.getMoneyFormatOptions(false);
    const allItems = getAllMonthExpensesSorted(plan, expenses);
    const monthSummary = computeMonthSummary(plan, expenses);

    const { root } = this.createViewShell(container, "finplans-root-reading finplans-root-expenses");

    const backLabel = returnTo.kind === "month"
      ? `Back to ${formatMonthLabel(returnTo.month)}`
      : "Back to budget";

    const header = root.createEl("header", { cls: "finplans-page-header" });
    const backWrap = header.createDiv({ cls: "finplans-back-header" });
    const backBtn = backWrap.createEl("button", {
      cls: "finplans-circle-btn",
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
    titleGroup.createEl("h1", {
      cls: "finplans-page-title",
      text: "Expenses"
    });
    titleGroup.createEl("p", {
      cls: "finplans-page-subtitle",
      text: formatMonthLabel(month)
    });

    // Hero summary card
    const summaryCard = root.createDiv({ cls: "finplans-hero-card finplans-hero-card-static is-compact" });
    const summaryTop = summaryCard.createDiv({ cls: "finplans-hero-top" });
    const summaryMain = summaryTop.createDiv({ cls: "finplans-hero-main" });
    summaryMain.createSpan({ cls: "finplans-card-label", text: "Total spent" });
    const heroTotalEl = summaryMain.createDiv({
      cls: "finplans-hero-value"
    });
    const heroCountEl = summaryTop.createSpan({
      cls: "finplans-status-pill is-accent"
    });

    // Search input (updates results & hero totals in-place without losing focus)
    const searchWrap = root.createDiv({ cls: "finplans-search-wrap" });
    const searchIcon = searchWrap.createSpan({
      cls: "finplans-search-icon",
      attr: { "aria-hidden": "true" }
    });
    setIcon(searchIcon, "search");
    const searchInput = searchWrap.createEl("input", {
      cls: "finplans-input finplans-search-input",
      attr: {
        type: "search",
        placeholder: "Search notes, pockets, or categories...",
        "aria-label": "Search expenses",
        enterkeyhint: "search"
      }
    });
    searchInput.value = this.expensesSearchQuery;
    const clearSearchBtn = searchWrap.createEl("button", {
      cls: "finplans-search-clear-btn",
      attr: {
        type: "button",
        "aria-label": "Clear search"
      }
    });
    setIcon(clearSearchBtn, "x");
    clearSearchBtn.toggleClass("is-hidden", !this.expensesSearchQuery);

    const filterBar = root.createDiv({ cls: "finplans-filter-bar" });

    // Pocket filter chips
    if (plan.pockets.length > 0) {
      const chipRow = filterBar.createDiv({ cls: "finplans-filter-chips" });
      const activePocketSet = this.selectedExpensesPocketIds
        ? new Set(this.selectedExpensesPocketIds)
        : null;
      const isMultiPocket = this.selectedExpensesPocketIds !== null && this.selectedExpensesPocketIds.length > 1;

      const allChip = chipRow.createEl("button", {
        cls: activePocketSet === null
          ? "finplans-filter-chip is-active"
          : "finplans-filter-chip",
        text: "All",
        attr: { type: "button" }
      });
      allChip.addEventListener("click", () => {
        if (this.selectedExpensesPocketIds !== null) {
          this.selectedExpensesPocketIds = null;
          void this.render();
        }
      });

      if (isMultiPocket) {
        const groupChip = chipRow.createEl("button", {
          cls: "finplans-filter-chip is-active",
          text: "Other pockets \u00d7",
          attr: { type: "button", "aria-label": "Clear other pockets filter" }
        });
        groupChip.addEventListener("click", () => {
          this.selectedExpensesPocketIds = null;
          void this.render();
        });
      }

      for (const pocket of plan.pockets) {
        const isActiveSingle =
          !isMultiPocket && activePocketSet !== null && activePocketSet.has(pocket.id);
        const chip = chipRow.createEl("button", {
          cls: isActiveSingle
            ? "finplans-filter-chip is-active"
            : "finplans-filter-chip",
          text: pocket.name,
          attr: { type: "button" }
        });
        chip.addEventListener("click", () => {
          if (!isActiveSingle) {
            this.selectedExpensesPocketIds = [pocket.id];
            void this.render();
          }
        });
      }
    }

    // Category filter chips (shown when >= 2 categories appear in month or a category filter is active)
    const presentCategoryIds = new Set<string>();
    for (const item of allItems) {
      presentCategoryIds.add(resolveExpenseCategory(item, expenseCategories).id);
    }
    const visibleCategories = expenseCategories.filter((cat) => presentCategoryIds.has(cat.id));
    if (visibleCategories.length >= 2 || this.selectedExpensesCategoryIds !== null) {
      const catRow = filterBar.createDiv({ cls: "finplans-filter-chips" });
      const activeCatSet = this.selectedExpensesCategoryIds
        ? new Set(this.selectedExpensesCategoryIds)
        : null;
      const isMultiCat =
        this.selectedExpensesCategoryIds !== null && this.selectedExpensesCategoryIds.length > 1;

      const allCatsChip = catRow.createEl("button", {
        cls: activeCatSet === null
          ? "finplans-filter-chip is-active"
          : "finplans-filter-chip",
        text: "All categories",
        attr: { type: "button" }
      });
      allCatsChip.addEventListener("click", () => {
        if (this.selectedExpensesCategoryIds !== null) {
          this.selectedExpensesCategoryIds = null;
          void this.render();
        }
      });

      if (isMultiCat) {
        const groupChip = catRow.createEl("button", {
          cls: "finplans-filter-chip is-active",
          text: "Others group \u00d7",
          attr: { type: "button", "aria-label": "Clear others group filter" }
        });
        groupChip.addEventListener("click", () => {
          this.selectedExpensesCategoryIds = null;
          void this.render();
        });
      }

      for (const cat of visibleCategories) {
        const isActiveSingle =
          !isMultiCat && activeCatSet !== null && activeCatSet.has(cat.id);
        const chip = catRow.createEl("button", {
          cls: isActiveSingle
            ? "finplans-filter-chip is-active"
            : "finplans-filter-chip",
          text: cat.label,
          attr: { type: "button" }
        });
        chip.addEventListener("click", () => {
          if (!isActiveSingle) {
            this.selectedExpensesCategoryIds = [cat.id];
            void this.render();
          }
        });
      }
    }

    const resultsContainer = root.createDiv({ cls: "finplans-expenses-results" });

    const renderFilteredResults = (): void => {
      const filteredItems = filterMonthExpenses(allItems, expenseCategories, {
        pocketIds: this.selectedExpensesPocketIds
          ? new Set(this.selectedExpensesPocketIds)
          : null,
        categoryIds: this.selectedExpensesCategoryIds
          ? new Set(this.selectedExpensesCategoryIds)
          : null,
        query: this.expensesSearchQuery
      });

      let filteredTotal: MinorUnits = 0;
      for (const item of filteredItems) {
        filteredTotal += item.amount;
      }

      heroTotalEl.setText(formatMoney(filteredTotal, exactFormat));
      heroCountEl.setText(
        filteredItems.length === 1 ? "1 expense" : `${filteredItems.length} expenses`
      );
      clearSearchBtn.toggleClass("is-hidden", !this.expensesSearchQuery);

      resultsContainer.empty();

      if (filteredItems.length === 0) {
        const hasFilters =
          this.selectedExpensesPocketIds !== null ||
          this.selectedExpensesCategoryIds !== null ||
          this.expensesSearchQuery.trim() !== "";
        if (allItems.length === 0) {
          resultsContainer.createDiv({
            cls: "finplans-empty-state",
            text: "No expenses logged this month."
          });
        } else if (hasFilters) {
          const emptyBox = resultsContainer.createDiv({
            cls: "finplans-empty-state finplans-empty-action"
          });
          emptyBox.createDiv({ text: "No expenses match your filters." });
          const clearBtn = emptyBox.createEl("button", {
            cls: "finplans-chip-btn",
            text: "Clear filters",
            attr: { type: "button" }
          });
          clearBtn.addEventListener("click", () => {
            this.resetExpensesFilters();
            void this.render();
          });
        }
        return;
      }

      const list = resultsContainer.createEl("section", { cls: "finplans-feed-list" });
      for (const group of groupByLocalDay(filteredItems)) {
        list.createDiv({ cls: "finplans-day-heading", text: group.heading });
        const groupCard = list.createDiv({ cls: "finplans-grouped-card" });
        for (const item of group.items) {
          const row = groupCard.createDiv({
            cls: "finplans-feed-row is-editable",
            attr: {
              role: "button",
              tabindex: "0",
              "aria-label": `Edit ${formatMoney(item.amount, exactFormat)} expense in ${item.pocketName}`
            }
          });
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
          const resolvedCategory = resolveExpenseCategory(item, expenseCategories);
          topRow.createSpan({
            cls: "finplans-pill finplans-pill-category",
            text: resolvedCategory.label
          });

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

          const openEdit = (): void => {
            new ExpenseEditModal(
              this.app,
              item,
              monthSummary.pockets,
              exactFormat,
              settings.timeFormat,
              expenseCategories,
              async (updates) => {
                await this.store.updateExpense(month, item.filePath, {
                  pocket: updates.pocket,
                  amount: updates.amount,
                  note: updates.note,
                  category: updates.category,
                  createdAt: item.createdAt
                });
                if (updates.pocket.id !== item.pocketId) {
                  new Notice(`Moved to "${updates.pocket.name}".`);
                }
                await this.render();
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

          const delBtn = row.createEl("button", {
            cls: "finplans-circle-danger-btn finplans-danger-icon",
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
    };

    searchInput.addEventListener("input", () => {
      this.expensesSearchQuery = searchInput.value;
      renderFilteredResults();
    });
    clearSearchBtn.addEventListener("click", () => {
      this.expensesSearchQuery = "";
      searchInput.value = "";
      searchInput.focus();
      renderFilteredResults();
    });

    renderFilteredResults();
    this.renderBottomNav(container, "budget");
  }

  private async renderFundsView(
    container: HTMLElement,
    gen: number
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

    const { stage, scroll, root } = this.createViewShell(container, "finplans-root-has-fab finplans-root-medium");

    const openAddFund = (): void => {
      new FundFormModal(this.app, sym, {
        mode: "create",
        title: "Create fund",
        onSubmit: async (name, target) => {
          const created = await this.store.addFund(name, target);
          this.pendingHighlightFundId = created.id;
          await this.render();
        }
      }).open();
    };

    const header = root.createEl("header", {
      cls: "finplans-page-header finplans-page-header-row"
    });
    const headerText = header.createDiv({ cls: "finplans-page-header-text" });
    headerText.createEl("h1", {
      cls: "finplans-page-title",
      text: "Funds"
    });
    this.renderNativeAddButton(header, "Add fund", "Add fund", openAddFund);

    const summaryCard = root.createDiv({ cls: "finplans-hero-card finplans-hero-card-static is-compact" });
    const summaryTop = summaryCard.createDiv({ cls: "finplans-hero-top" });
    const summaryMain = summaryTop.createDiv({ cls: "finplans-hero-main" });
    summaryMain.createSpan({ cls: "finplans-card-label", text: "Total in funds" });
    summaryMain.createDiv({
      cls: "finplans-hero-value",
      text: formatMoney(overview.totalBalance, cardFormat)
    });
    summaryTop.createSpan({
      cls: "finplans-status-pill is-accent",
      text: overview.funds.length === 1
        ? "1 active fund"
        : `${overview.funds.length} active funds`
    });

    const list = root.createEl("section", { cls: "finplans-pocket-list" });
    if (overview.funds.length === 0) {
      list.createDiv({
        cls: "finplans-empty-state",
        text: "No funds yet. Tap + to create your first fund."
      });
    } else {
      const dragHandle = attachDragReorder({
        listEl: list,
        scrollEl: scroll,
        containerEl: container,
        itemSelector: ".finplans-pocket-card",
        ignoreSelector: ".finplans-card-actions, button, input, select, a",
        onDragStateChange: (dragging) => {
          this.isDragging = dragging;
        },
        onCommitOrder: async (_zone, orderedIds) => {
          this.suppressExternalRefreshUntil = Date.now() + 700;
          try {
            await this.store.reorderFunds(orderedIds);
          } catch (err) {
            new Notice(err instanceof Error ? err.message : "Failed to reorder funds.");
            await this.render();
          }
        }
      });
      this.activeDragCleanup = dragHandle.destroy;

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
          settings,
          dragHandle.wasRecentlyDragged
        );
      }
    }

    this.renderFab(stage, "Add fund", openAddFund);

    this.renderBottomNav(container, "funds");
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
    settings: FinPlansSettings,
    wasRecentlyDragged: () => boolean
  ): void {
    const classes = ["finplans-pocket-card"];
    if (this.pendingHighlightFundId === summary.fund.id) {
      classes.push("is-just-updated");
      this.pendingHighlightFundId = null;
    }

    const card = listEl.createEl("article", {
      cls: classes.join(" "),
      attr: {
        role: "button",
        tabindex: "0",
        "data-drag-id": summary.fund.id,
        "data-drag-zone": "all",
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
          },
          onOpenOptions: (evt, closeModal) => {
            this.openFundContextMenu(
              { x: evt.clientX, y: evt.clientY },
              summary,
              fundsById,
              exactFormat,
              settings,
              closeModal
            );
          }
        }
      ).open();
    };

    const isInsideQuickBtn = (target: EventTarget | null): boolean =>
      isElement(target) &&
      target.closest(".finplans-card-actions") !== null;

    card.addEventListener("contextmenu", (evt) => {
      evt.preventDefault();
      if (this.isDesktopEnv(card)) {
        this.openFundContextMenu({ x: evt.clientX, y: evt.clientY }, summary, fundsById, exactFormat, settings);
      }
    });

    card.addEventListener("click", (evt) => {
      if (isInsideQuickBtn(evt.target) || wasRecentlyDragged()) {
        return;
      }
      openActionModal();
    });
    card.addEventListener("keydown", (evt) => {
      if (isInsideQuickBtn(evt.target)) {
        return;
      }
      if (evt.key === "Enter") {
        evt.preventDefault();
        openActionModal();
      } else if (evt.key === " ") {
        evt.preventDefault();
      }
    });
    card.addEventListener("keyup", (evt) => {
      if (isInsideQuickBtn(evt.target)) {
        return;
      }
      if (evt.key === " ") {
        openActionModal();
      }
    });

    const hasTarget = summary.fund.target !== undefined && summary.fund.target > 0;
    const isComplete = hasTarget && summary.fund.target !== undefined && summary.balance >= summary.fund.target;

    const headerRow = card.createDiv({ cls: "finplans-pocket-header" });
    const mainInfo = headerRow.createDiv({ cls: "finplans-pocket-main" });
    const titleRow = mainInfo.createDiv({ cls: "finplans-pocket-title-row" });
    titleRow.createEl("h2", { cls: "finplans-pocket-name", text: summary.fund.name });

    const amountRow = mainInfo.createDiv({ cls: "finplans-pocket-amount-row" });
    amountRow.createSpan({
      cls: "finplans-pocket-remaining",
      text: formatMoney(summary.balance, cardFormat)
    });
    if (isComplete) {
      amountRow.createSpan({ cls: "finplans-status-pill is-success", text: "Goal met" });
    }

    const cardActions = headerRow.createDiv({ cls: "finplans-card-actions" });

    const moreBtn = cardActions.createEl("button", {
      cls: "finplans-card-more-btn",
      attr: {
        type: "button",
        "aria-label": `Options for ${summary.fund.name}`
      }
    });
    setIcon(moreBtn, "more-vertical");
    moreBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      const anchor = evt.clientX === 0 && evt.clientY === 0
        ? (() => {
            const rect = moreBtn.getBoundingClientRect();
            return { x: rect.left, y: rect.bottom + 4 };
          })()
        : { x: evt.clientX, y: evt.clientY };
      this.openFundContextMenu(anchor, summary, fundsById, exactFormat, settings);
    });
    moreBtn.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.stopPropagation();
      }
    });
    moreBtn.addEventListener("keyup", (evt) => {
      if (evt.key === " ") {
        evt.stopPropagation();
      }
    });

    const quickBtn = cardActions.createEl("button", {
      cls: "finplans-quick-add-btn",
      attr: {
        type: "button",
        "aria-label": `Manage ${summary.fund.name}`
      }
    });
    setIcon(quickBtn, "arrow-left-right");
    quickBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      openActionModal();
    });
    quickBtn.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter" || evt.key === " ") {
        evt.stopPropagation();
      }
    });
    quickBtn.addEventListener("keyup", (evt) => {
      if (evt.key === " ") {
        evt.stopPropagation();
      }
    });

    if (hasTarget && summary.fund.target !== undefined) {
      if (settings.showProgressBars) {
        const pct = Math.min(100, Math.max(0, Math.round((summary.balance / summary.fund.target) * 100)));
        card.createEl("progress", {
          cls: isComplete ? "finplans-progress is-complete" : "finplans-progress",
          attr: {
            max: "100",
            value: String(pct),
            "aria-label": `${summary.fund.name} goal progress`
          }
        });
      }
      card.createDiv({
        cls: "finplans-pocket-subtext",
        text: `Saved ${formatMoney(summary.balance, cardFormat)} of ${formatMoney(summary.fund.target, cardFormat)}`
      });
    } else {
      const activityText = summary.transactionCount === 0
        ? "No activity yet"
        : summary.transactionCount === 1
          ? "1 entry"
          : `${summary.transactionCount} entries`;
      card.createDiv({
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
    settings: FinPlansSettings,
    onBeforeAction?: () => void
  ): void {
    const sym = exactFormat.currencySymbol;
    const menu = new Menu();

    menu.addItem((item) => {
      item
        .setTitle("Manage history")
        .setIcon("list")
        .onClick(() => {
          onBeforeAction?.();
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
          onBeforeAction?.();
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
          onBeforeAction?.();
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

    const settings = this.store.getCurrentSettings();
    const cardFormat = this.store.getMoneyFormatOptions(true);
    const { stage, root } = this.createViewShell(container, "finplans-root-has-fab finplans-root-medium");

    const openPlanMonth = (): void => {
      const nextMonth = getDefaultNewMonthKey(allMonths, currentMonth);
      this.setupDraft = null;
      this.route = { kind: "setup", initialMonth: nextMonth, fromMonths: true };
      void this.render();
    };

    const header = root.createEl("header", {
      cls: "finplans-page-header finplans-page-header-row"
    });
    const headerText = header.createDiv({ cls: "finplans-page-header-text" });
    headerText.createEl("h1", {
      cls: "finplans-page-title",
      text: "History"
    });
    this.renderNativeAddButton(header, "Plan month", "Plan new month", openPlanMonth);

    const list = root.createEl("section", { cls: "finplans-pocket-list" });
    if (summaries.length === 0) {
      list.createDiv({
        cls: "finplans-empty-state",
        text: "No months planned yet. Tap + to plan your first month."
      });
    } else {
      for (const summary of summaries) {
        const kind = classifyMonth(summary.month, currentMonth);
        const isOverspent = summary.totalRemaining < 0;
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
          ? "finplans-status-pill is-accent"
          : kind === "upcoming"
            ? "finplans-status-pill is-upcoming"
            : "finplans-status-pill";
        const badgeText = kind === "current"
          ? "Current"
          : kind === "upcoming"
            ? "Upcoming"
            : "Past";
        titleRow.createSpan({ cls: badgeCls, text: badgeText });

        const rightMeta = topRow.createDiv({ cls: "finplans-history-right" });
        rightMeta.createSpan({
          cls: isOverspent ? "finplans-history-remaining is-negative" : "finplans-history-remaining",
          text: formatMoney(summary.totalRemaining, cardFormat)
        });
        if (isOverspent) {
          rightMeta.createSpan({ cls: "finplans-status-pill is-error", text: "Over" });
        } else {
          rightMeta.createSpan({ cls: "finplans-remaining-suffix", text: "Left" });
        }

        if (settings.showProgressBars) {
          const budgetBasis = summary.totalAllocated > 0
            ? summary.totalAllocated
            : summary.totalIncome;
          const progress = computeSpendProgress(summary.totalSpent, budgetBasis);
          card.createEl("progress", {
            cls: progress.isOverspent ? "finplans-progress is-overspent" : "finplans-progress",
            attr: {
              max: "100",
              value: String(progress.spentPercent),
              "aria-label": `${formatMonthLabel(summary.month)} spending progress`
            }
          });
        }

        card.createDiv({
          cls: "finplans-pocket-subtext",
          text: `Spent ${formatMoney(summary.totalSpent, cardFormat)} of ${formatMoney(summary.totalIncome, cardFormat)}`
        });

        card.addEventListener("click", () => {
          this.pocketFilter = "all";
          this.route = summary.month === currentMonth
            ? { kind: "home" }
            : { kind: "month", month: summary.month };
          void this.render();
        });
      }
    }

    this.renderFab(stage, "Plan new month", openPlanMonth);

    this.renderBottomNav(container, "history");
  }

  private renderSettingsView(container: HTMLElement): void {
    const settings = this.store.getCurrentSettings();
    const { root } = this.createViewShell(container, "finplans-root-reading finplans-root-settings");

    const header = root.createEl("header", { cls: "finplans-page-header" });
    header.createEl("h1", {
      cls: "finplans-page-title",
      text: "Settings"
    });

    const addTextRow = (
      card: HTMLElement,
      id: string,
      label: string,
      desc: string,
      value: string,
      placeholder: string,
      key: FinPlansSettingKey,
      onCommit?: () => void
    ): void => {
      const row = card.createDiv({ cls: "finplans-setting-row is-stacked is-control-row" });
      const info = row.createDiv({ cls: "finplans-setting-info" });
      info.createEl("label", { cls: "finplans-setting-name", text: label, attr: { for: id } });
      info.createDiv({ cls: "finplans-setting-desc", text: desc });
      const input = row.createEl("input", {
        cls: "finplans-input",
        attr: {
          id,
          type: "text",
          placeholder,
          enterkeyhint: "done"
        }
      });
      input.value = value;
      attachKeyboardSafeFocus(input, row);
      input.addEventListener("change", () => {
        onCommit?.();
        void this.onUpdateSetting(key, input.value);
      });
      input.addEventListener("keydown", (evt) => {
        if (evt.key === "Enter") {
          evt.preventDefault();
          input.blur();
        }
      });
    };

    const addSelectRow = <T extends string>(
      card: HTMLElement,
      id: string,
      label: string,
      desc: string,
      value: T,
      options: Record<T, string>,
      key: FinPlansSettingKey
    ): void => {
      const row = card.createDiv({ cls: "finplans-setting-row is-stacked is-control-row" });
      const info = row.createDiv({ cls: "finplans-setting-info" });
      info.createEl("label", { cls: "finplans-setting-name", text: label, attr: { for: id } });
      info.createDiv({ cls: "finplans-setting-desc", text: desc });
      const select = row.createEl("select", {
        cls: "finplans-select",
        attr: { id }
      });
      for (const [optVal, optLabel] of Object.entries<string>(options)) {
        const opt = select.createEl("option", {
          text: optLabel,
          attr: { value: optVal }
        });
        if (optVal === value) {
          opt.selected = true;
        }
      }
      select.addEventListener("change", () => {
        void this.onUpdateSetting(key, select.value);
      });
    };

    const addToggleRow = (
      card: HTMLElement,
      id: string,
      label: string,
      desc: string,
      checked: boolean,
      key: FinPlansSettingKey
    ): void => {
      const row = card.createDiv({ cls: "finplans-setting-row is-inline" });
      const info = row.createDiv({ cls: "finplans-setting-info" });
      info.createEl("label", { cls: "finplans-setting-name", text: label, attr: { for: id } });
      info.createDiv({ cls: "finplans-setting-desc", text: desc });
      const toggle = row.createEl("input", {
        cls: "finplans-switch",
        attr: {
          id,
          type: "checkbox",
          role: "switch"
        }
      });
      toggle.checked = checked;
      toggle.addEventListener("change", () => {
        void this.onUpdateSetting(key, toggle.checked);
      });
    };

    // Group 1: Storage
    const storageGroup = root.createEl("section", { cls: "finplans-settings-group" });
    storageGroup.createDiv({ cls: "finplans-section-label", text: "Storage" });
    const storageCard = storageGroup.createDiv({ cls: "finplans-settings-card" });
    addTextRow(
      storageCard,
      "finplans-setting-root-folder",
      "Data folder",
      "Vault folder where monthly plans, recurring templates, and expense notes are stored.",
      settings.rootFolder,
      "FinPlans",
      "rootFolder",
      () => {
        this.setupDraft = null;
        this.resetExpensesFilters();
        this.pocketFilter = "all";
        this.lastBudgetRoute = { kind: "home" };
      }
    );

    // Group 2: Currency and numbers
    const currencyGroup = root.createEl("section", { cls: "finplans-settings-group" });
    currencyGroup.createDiv({ cls: "finplans-section-label", text: "Currency and numbers" });
    const currencyCard = currencyGroup.createDiv({ cls: "finplans-settings-card" });
    addTextRow(
      currencyCard,
      "finplans-setting-currency-symbol",
      "Currency symbol",
      "Symbol shown next to monetary amounts.",
      settings.currencySymbol,
      "৳",
      "currencySymbol"
    );
    addSelectRow(
      currencyCard,
      "finplans-setting-currency-position",
      "Currency symbol position",
      "Place the currency symbol before or after the number.",
      settings.currencyPosition,
      CURRENCY_POSITION_OPTIONS,
      "currencyPosition"
    );
    addSelectRow(
      currencyCard,
      "finplans-setting-number-grouping",
      "Number grouping",
      "Choose how thousands commas are placed in displayed amounts.",
      settings.numberGrouping,
      NUMBER_GROUPING_OPTIONS,
      "numberGrouping"
    );
    addSelectRow(
      currencyCard,
      "finplans-setting-decimal-display",
      "Decimal display",
      "Control how decimal digits appear on formatted amounts.",
      settings.decimalDisplay,
      DECIMAL_DISPLAY_OPTIONS,
      "decimalDisplay"
    );
    addToggleRow(
      currencyCard,
      "finplans-setting-compact-numbers",
      "Compact numbers",
      "Shorten large amounts (1k, 1.5M) on summary and pocket cards. Detailed lists and files keep exact amounts.",
      settings.compactNumbers,
      "compactNumbers"
    );

    // Group 3: Interface
    const uiGroup = root.createEl("section", { cls: "finplans-settings-group" });
    uiGroup.createDiv({ cls: "finplans-section-label", text: "Interface" });
    const uiCard = uiGroup.createDiv({ cls: "finplans-settings-card" });
    addToggleRow(
      uiCard,
      "finplans-setting-fade-empty",
      "Fade empty pockets",
      "Fade pockets with 0 remaining and move them to the bottom of the list.",
      settings.fadeEmptyPockets,
      "fadeEmptyPockets"
    );
    addToggleRow(
      uiCard,
      "finplans-setting-progress-bars",
      "Show progress bars",
      "Show a spent-to-budget progress bar on each pocket card.",
      settings.showProgressBars,
      "showProgressBars"
    );
    addSelectRow(
      uiCard,
      "finplans-setting-time-format",
      "Time format",
      "Choose 12-hour or 24-hour timestamps for logged entries.",
      settings.timeFormat,
      TIME_FORMAT_OPTIONS,
      "timeFormat"
    );

    // Group 4: Expense categories
    const categoriesGroup = root.createEl("section", { cls: "finplans-settings-group" });
    categoriesGroup.createDiv({ cls: "finplans-section-label", text: "Expense categories" });
    const categoriesCard = categoriesGroup.createDiv({ cls: "finplans-settings-card" });

    const addRow = categoriesCard.createDiv({ cls: "finplans-setting-row is-stacked" });
    const addInfo = addRow.createDiv({ cls: "finplans-setting-info" });
    addInfo.createEl("label", {
      cls: "finplans-setting-name",
      text: "Add category",
      attr: { for: "finplans-setting-new-category" }
    });
    addInfo.createDiv({
      cls: "finplans-setting-desc",
      text: "Expenses whose note matches a category name (case-insensitive) count in that category."
    });
    const addForm = addRow.createEl("form", { cls: "finplans-category-add-row" });
    const addInput = addForm.createEl("input", {
      cls: "finplans-input",
      attr: {
        id: "finplans-setting-new-category",
        type: "text",
        placeholder: "Rent and bills",
        maxlength: String(MAX_CATEGORY_LABEL_LENGTH),
        enterkeyhint: "done"
      }
    });
    addForm.createEl("button", {
      cls: "mod-cta finplans-category-add-btn",
      text: "Add",
      attr: { type: "submit" }
    });
    const addError = addRow.createDiv({
      cls: "finplans-form-error",
      attr: { "aria-live": "polite" }
    });
    attachKeyboardSafeFocus(addInput, addRow);
    addInput.addEventListener("input", () => {
      if (addError.textContent) {
        addError.setText("");
      }
    });

    const listRow = categoriesCard.createDiv({ cls: "finplans-setting-row is-stacked" });
    const listWrap = listRow.createDiv({ cls: "finplans-category-setting-list" });

    const resetRow = categoriesCard.createDiv({ cls: "finplans-setting-row is-inline" });
    const resetInfo = resetRow.createDiv({ cls: "finplans-setting-info" });
    resetInfo.createDiv({ cls: "finplans-setting-name", text: "Default categories" });
    resetInfo.createDiv({
      cls: "finplans-setting-desc",
      text: "Restore the built-in categories. Existing expense files stay unchanged."
    });
    const resetBtn = resetRow.createEl("button", {
      cls: "finplans-chip-btn",
      text: "Reset defaults",
      attr: { type: "button" }
    });

    const renderCategoryList = (): void => {
      const currentCategories = normalizeExpenseCategories(
        this.store.getCurrentSettings().expenseCategories
      );
      listWrap.empty();
      for (const cat of currentCategories) {
        const catRow = listWrap.createDiv({ cls: "finplans-category-setting-row" });
        catRow.createSpan({ cls: "finplans-category-setting-name", text: cat.label });
        if (cat.id === OTHERS_CATEGORY_ID) {
          catRow.createSpan({ cls: "finplans-status-pill", text: "Default" });
        } else {
          const delBtn = catRow.createEl("button", {
            cls: "finplans-circle-danger-btn finplans-danger-icon",
            attr: {
              type: "button",
              "aria-label": `Delete ${cat.label}`
            }
          });
          setIcon(delBtn, "trash-2");
          attachTwoTapConfirm(delBtn, () => {
            const next = deleteExpenseCategory(
              this.store.getCurrentSettings().expenseCategories,
              cat.id
            );
            void this.onUpdateSetting("expenseCategories", next, this.leaf)
              .then(() => {
                renderCategoryList();
              })
              .catch((err: unknown) => {
                new Notice(err instanceof Error ? err.message : "Failed to delete category.");
              });
          });
        }
      }
      resetBtn.disabled = areDefaultExpenseCategories(currentCategories);
    };

    addForm.addEventListener("submit", (evt) => {
      evt.preventDefault();
      const result = addExpenseCategory(
        this.store.getCurrentSettings().expenseCategories,
        addInput.value
      );
      if (result.error) {
        addError.setText(result.error);
        addInput.focus();
        return;
      }
      addError.setText("");
      addInput.value = "";
      void this.onUpdateSetting("expenseCategories", result.categories, this.leaf)
        .then(() => {
          renderCategoryList();
        })
        .catch((err: unknown) => {
          const message = err instanceof Error ? err.message : "Failed to save categories.";
          addError.setText(message);
          new Notice(message);
        });
    });

    resetBtn.addEventListener("click", () => {
      void this.onUpdateSetting("expenseCategories", createDefaultExpenseCategories(), this.leaf)
        .then(() => {
          renderCategoryList();
        })
        .catch((err: unknown) => {
          new Notice(err instanceof Error ? err.message : "Failed to reset categories.");
        });
    });

    renderCategoryList();

    this.renderBottomNav(container, "settings");
  }
}
