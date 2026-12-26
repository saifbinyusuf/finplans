import { type App, TFile, TFolder, normalizePath } from "obsidian";
import {
  classifyMonth,
  formatMonthLabel,
  generateRandomChars,
  generateShortId,
  getCurrentMonthKey,
  isValidMonthKey,
  mergeMissingRecurringPockets,
  movePocketBudgetInPlan,
  syncPlanRecurringFlags
} from "../logic/budget";
import {
  canDeleteFund,
  canDeleteFundTransaction,
  computeFundsSummary
} from "../logic/funds";
import { reorderItemsByIds } from "../logic/reorder";
import type {
  ExpenseCategory,
  ExpenseEntry,
  FinPlansSettings,
  Fund,
  FundTransaction,
  FundsConfig,
  MinorUnits,
  MoneyFormatOptions,
  MonthlyPlan,
  Pocket,
  RecurringConfig
} from "../types";
import {
  buildExpenseFilename,
  buildFundTransactionFilename,
  parseExpenseMarkdown,
  parseFundTransactionMarkdown,
  parseFundsMarkdown,
  parsePlanMarkdown,
  parseRecurringMarkdown,
  serializeExpenseMarkdown,
  serializeFundTransactionMarkdown,
  serializeFundsMarkdown,
  serializePlanMarkdown,
  serializeRecurringMarkdown
} from "./markdown";

/**
 * Sync-safe vault storage layer backed exclusively by Obsidian's `vault` and `fileManager` APIs.
 * Every expense is written to an independent timestamped Markdown note so concurrent edits
 * across devices never overwrite each other.
 */
export class VaultStore {
  constructor(
    private readonly app: App,
    private readonly getSettings: () => FinPlansSettings
  ) {}

  getCurrentSettings(): FinPlansSettings {
    return this.getSettings();
  }

  getCurrencySymbol(): string {
    return this.getSettings().currencySymbol.trim() || "৳";
  }

  getMoneyFormatOptions(allowCompact = false): MoneyFormatOptions {
    const s = this.getSettings();
    return {
      currencySymbol: s.currencySymbol.trim() || "৳",
      currencyPosition: s.currencyPosition,
      numberGrouping: s.numberGrouping,
      decimalDisplay: s.decimalDisplay,
      compact: allowCompact && s.compactNumbers
    };
  }

  getRootPath(): string {
    const raw = this.getSettings().rootFolder.trim() || "FinPlans";
    return normalizePath(raw);
  }

  getRecurringPath(): string {
    return normalizePath(`${this.getRootPath()}/recurring.md`);
  }

  getMonthFolderPath(month: string): string {
    return normalizePath(`${this.getRootPath()}/${month}`);
  }

  getPlanPath(month: string): string {
    return normalizePath(`${this.getMonthFolderPath(month)}/plan.md`);
  }

  getExpensesFolderPath(month: string): string {
    return normalizePath(`${this.getMonthFolderPath(month)}/expenses`);
  }

  getFundsFolderPath(): string {
    return normalizePath(`${this.getRootPath()}/funds`);
  }

  getFundsConfigPath(): string {
    return normalizePath(`${this.getFundsFolderPath()}/funds.md`);
  }

  getFundTransactionsFolderPath(): string {
    return normalizePath(`${this.getFundsFolderPath()}/transactions`);
  }

  /** Checks whether a vault path falls inside the configured FinPlans root folder. */
  isFinPlansPath(path: string): boolean {
    const root = this.getRootPath();
    const normalized = normalizePath(path);
    return normalized === root || normalized.startsWith(`${root}/`);
  }

  async ensureFolder(folderPath: string): Promise<void> {
    const normalized = normalizePath(folderPath);
    if (!normalized || normalized === ".") {
      return;
    }

    const segments = normalized.split("/").filter(Boolean);
    let current = "";

    for (const segment of segments) {
      current = current ? `${current}/${segment}` : segment;
      const existing = this.app.vault.getAbstractFileByPath(current);
      if (existing instanceof TFolder) {
        continue;
      }
      if (existing instanceof TFile) {
        throw new Error(`Expected folder at "${current}", found file.`);
      }
      try {
        await this.app.vault.createFolder(current);
      } catch (err) {
        // Ignore race when another sync operation created the folder concurrently
        const after = this.app.vault.getAbstractFileByPath(current);
        if (!(after instanceof TFolder)) {
          throw err;
        }
      }
    }
  }

  private async writeTextFile(filePath: string, content: string): Promise<void> {
    const normalized = normalizePath(filePath);
    const lastSlash = normalized.lastIndexOf("/");
    if (lastSlash > 0) {
      await this.ensureFolder(normalized.slice(0, lastSlash));
    }

    const existing = this.app.vault.getAbstractFileByPath(normalized);
    if (existing instanceof TFile) {
      await this.app.vault.modify(existing, content);
      return;
    }

    await this.app.vault.create(normalized, content);
  }

  async loadRecurring(): Promise<RecurringConfig> {
    const file = this.app.vault.getAbstractFileByPath(this.getRecurringPath());
    if (!(file instanceof TFile)) {
      return { defaultIncome: 0, pockets: [] };
    }
    const content = await this.app.vault.read(file);
    return parseRecurringMarkdown(content);
  }

  async saveRecurring(config: RecurringConfig): Promise<void> {
    const content = serializeRecurringMarkdown(config, this.getMoneyFormatOptions(false));
    await this.writeTextFile(this.getRecurringPath(), content);
  }

  hasMonthPlan(month: string): boolean {
    const file = this.app.vault.getAbstractFileByPath(this.getPlanPath(month));
    return file instanceof TFile;
  }

  async loadMonthPlan(month: string): Promise<MonthlyPlan | null> {
    const file = this.app.vault.getAbstractFileByPath(this.getPlanPath(month));
    if (!(file instanceof TFile)) {
      return null;
    }
    const content = await this.app.vault.read(file);
    return parsePlanMarkdown(content, month);
  }

  async saveMonthPlan(plan: MonthlyPlan): Promise<void> {
    const content = serializePlanMarkdown(plan, this.getMoneyFormatOptions(false));
    await this.writeTextFile(this.getPlanPath(plan.month), content);
  }

  async createMonthPlan(plan: MonthlyPlan): Promise<void> {
    if (!isValidMonthKey(plan.month)) {
      throw new Error(`Invalid month key: ${plan.month}`);
    }
    if (this.hasMonthPlan(plan.month)) {
      throw new Error(`${formatMonthLabel(plan.month)} already exists.`);
    }
    await this.saveMonthPlan(plan);
  }

  async renameMonth(oldMonth: string, newMonth: string): Promise<MonthlyPlan> {
    if (!isValidMonthKey(newMonth)) {
      throw new Error(`Invalid month key: ${newMonth}`);
    }
    if (oldMonth === newMonth) {
      return this.requireMonthPlan(oldMonth);
    }
    if (this.hasMonthPlan(newMonth)) {
      throw new Error(`${formatMonthLabel(newMonth)} already exists.`);
    }
    const targetPath = this.getMonthFolderPath(newMonth);
    if (this.app.vault.getAbstractFileByPath(targetPath) !== null) {
      throw new Error(`Folder for ${formatMonthLabel(newMonth)} already exists.`);
    }

    const oldFolder = this.app.vault.getAbstractFileByPath(this.getMonthFolderPath(oldMonth));
    if (!(oldFolder instanceof TFolder)) {
      throw new Error(`No folder found for ${oldMonth}.`);
    }

    await this.app.fileManager.renameFile(oldFolder, targetPath);

    const movedPlan = await this.requireMonthPlan(newMonth);
    const updated: MonthlyPlan = {
      ...movedPlan,
      month: newMonth
    };
    await this.saveMonthPlan(updated);

    const fundTransactions = await this.loadFundTransactions();
    const moneyFormat = this.getMoneyFormatOptions(false);
    const timeFormat = this.getSettings().timeFormat;
    for (const tx of fundTransactions) {
      if (tx.month === oldMonth) {
        const { filePath, ...rest } = tx;
        const content = serializeFundTransactionMarkdown(
          { ...rest, month: newMonth },
          moneyFormat,
          timeFormat
        );
        await this.writeTextFile(filePath, content);
      }
    }

    return updated;
  }

  async deleteMonth(month: string): Promise<void> {
    const folder = this.app.vault.getAbstractFileByPath(this.getMonthFolderPath(month));
    if (folder instanceof TFolder) {
      await this.app.fileManager.trashFile(folder);
    }
  }

  async loadMonthExpenses(month: string): Promise<ExpenseEntry[]> {
    const folder = this.app.vault.getAbstractFileByPath(this.getExpensesFolderPath(month));
    if (!(folder instanceof TFolder)) {
      return [];
    }

    const entries: ExpenseEntry[] = [];
    for (const child of folder.children) {
      if (child instanceof TFile && child.extension === "md") {
        const content = await this.app.vault.read(child);
        const parsed = parseExpenseMarkdown(content, child.path);
        if (parsed) {
          entries.push(parsed);
        }
      }
    }
    return entries;
  }

  async loadMonthData(
    month: string
  ): Promise<{ plan: MonthlyPlan | null; expenses: ExpenseEntry[] }> {
    const [plan, expenses] = await Promise.all([
      this.loadMonthPlan(month),
      this.loadMonthExpenses(month)
    ]);
    return { plan, expenses };
  }

  /** Returns all `YYYY-MM` folders containing a `plan.md`, sorted newest-first. */
  listAvailableMonths(): string[] {
    const root = this.app.vault.getAbstractFileByPath(this.getRootPath());
    if (!(root instanceof TFolder)) {
      return [];
    }

    const months: string[] = [];
    for (const child of root.children) {
      if (child instanceof TFolder && isValidMonthKey(child.name) && this.hasMonthPlan(child.name)) {
        months.push(child.name);
      }
    }
    return months.sort((a, b) => b.localeCompare(a));
  }

  async addExpense(
    month: string,
    pocket: Pocket,
    amount: MinorUnits,
    note: string,
    category?: ExpenseCategory
  ): Promise<ExpenseEntry> {
    const expensesFolder = this.getExpensesFolderPath(month);
    await this.ensureFolder(expensesFolder);

    const now = new Date();
    const createdAt = now.toISOString();

    let filePath = "";
    for (let attempt = 0; attempt < 5; attempt++) {
      const filename = buildExpenseFilename(now, generateRandomChars(4));
      const candidate = normalizePath(`${expensesFolder}/${filename}`);
      if (!this.app.vault.getAbstractFileByPath(candidate)) {
        filePath = candidate;
        break;
      }
    }

    if (!filePath) {
      const fallbackName = buildExpenseFilename(now, generateRandomChars(8));
      filePath = normalizePath(`${expensesFolder}/${fallbackName}`);
    }

    const trimmedNote = note.trim();
    const payload: Omit<ExpenseEntry, "filePath"> = {
      pocketId: pocket.id,
      amount,
      note: trimmedNote,
      createdAt
    };
    if (category) {
      payload.category = category;
    }

    const content = serializeExpenseMarkdown(
      payload,
      pocket.name,
      this.getMoneyFormatOptions(false),
      this.getSettings().timeFormat,
      this.getSettings().expenseCategories
    );

    await this.app.vault.create(filePath, content);

    return {
      filePath,
      ...payload
    };
  }

  async deleteExpense(filePath: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(normalizePath(filePath));
    if (file instanceof TFile) {
      await this.app.fileManager.trashFile(file);
    }
  }

  async updateExpense(
    _month: string,
    filePath: string,
    updates: {
      pocket: Pocket;
      amount: MinorUnits;
      note: string;
      category?: ExpenseCategory;
      createdAt: string;
    }
  ): Promise<ExpenseEntry> {
    const normalized = normalizePath(filePath);
    const file = this.app.vault.getAbstractFileByPath(normalized);
    if (!(file instanceof TFile)) {
      throw new Error("Expense file not found.");
    }

    const trimmedNote = updates.note.trim();
    const payload: Omit<ExpenseEntry, "filePath"> = {
      pocketId: updates.pocket.id,
      amount: updates.amount,
      note: trimmedNote,
      createdAt: updates.createdAt
    };
    if (updates.category) {
      payload.category = updates.category;
    }

    const content = serializeExpenseMarkdown(
      payload,
      updates.pocket.name,
      this.getMoneyFormatOptions(false),
      this.getSettings().timeFormat,
      this.getSettings().expenseCategories
    );

    await this.app.vault.modify(file, content);

    return {
      filePath: normalized,
      ...payload
    };
  }

  async movePocketBudget(
    month: string,
    fromPocketId: string,
    toPocketId: string,
    amount: MinorUnits
  ): Promise<MonthlyPlan> {
    const plan = await this.requireMonthPlan(month);
    const updated = movePocketBudgetInPlan(plan, fromPocketId, toPocketId, amount);
    await this.saveMonthPlan(updated);
    return updated;
  }

  async reorderMonthPockets(
    month: string,
    orderedVisibleIds: string[]
  ): Promise<MonthlyPlan> {
    const plan = await this.requireMonthPlan(month);
    const reordered = reorderItemsByIds(plan.pockets, orderedVisibleIds);
    if (!reordered.changed) {
      return plan;
    }
    const updated: MonthlyPlan = {
      ...plan,
      pockets: reordered.items
    };
    await this.saveMonthPlan(updated);
    return updated;
  }

  async reorderRecurringPockets(orderedIds: string[]): Promise<RecurringConfig> {
    const recurring = await this.loadRecurring();
    const reordered = reorderItemsByIds(recurring.pockets, orderedIds);
    if (!reordered.changed) {
      return recurring;
    }
    const updated: RecurringConfig = {
      ...recurring,
      pockets: reordered.items
    };
    await this.saveRecurring(updated);
    return updated;
  }

  async reorderFunds(orderedIds: string[]): Promise<FundsConfig> {
    const config = await this.loadFundsConfig();
    const reordered = reorderItemsByIds(config.funds, orderedIds);
    if (!reordered.changed) {
      return config;
    }
    const updated: FundsConfig = {
      funds: reordered.items
    };
    await this.saveFundsConfig(updated);
    return updated;
  }

  private async requireMonthPlan(month: string): Promise<MonthlyPlan> {
    const plan = await this.loadMonthPlan(month);
    if (!plan) {
      throw new Error(`No monthly plan found for ${month}.`);
    }
    return plan;
  }

  async updatePocketSize(
    month: string,
    pocketId: string,
    newAmount: MinorUnits
  ): Promise<MonthlyPlan> {
    const plan = await this.requireMonthPlan(month);
    const updated: MonthlyPlan = {
      ...plan,
      pockets: plan.pockets.map((p) =>
        p.id === pocketId ? { ...p, amount: newAmount } : p
      )
    };
    await this.saveMonthPlan(updated);
    return updated;
  }

  async renamePocket(
    month: string,
    pocketId: string,
    newName: string
  ): Promise<MonthlyPlan> {
    const trimmed = newName.trim();
    const plan = await this.requireMonthPlan(month);
    const updated: MonthlyPlan = {
      ...plan,
      pockets: plan.pockets.map((p) =>
        p.id === pocketId ? { ...p, name: trimmed } : p
      )
    };
    await this.saveMonthPlan(updated);
    return updated;
  }

  async addPocket(
    month: string,
    name: string,
    amount: MinorUnits,
    makeRecurring: boolean
  ): Promise<MonthlyPlan> {
    const plan = await this.requireMonthPlan(month);
    const id = generateShortId("pkt");
    const trimmed = name.trim();
    const newPocket: Pocket = {
      id,
      name: trimmed,
      amount,
      isRecurring: makeRecurring
    };

    const updated: MonthlyPlan = {
      ...plan,
      pockets: [...plan.pockets, newPocket]
    };
    await this.saveMonthPlan(updated);

    if (makeRecurring) {
      const recurring = await this.loadRecurring();
      await this.saveRecurring({
        ...recurring,
        pockets: [...recurring.pockets, { id, name: trimmed, amount }]
      });
    }

    return updated;
  }

  async togglePocketRecurring(
    month: string,
    pocketId: string
  ): Promise<{ plan: MonthlyPlan; isRecurring: boolean }> {
    if (classifyMonth(month, getCurrentMonthKey()) === "past") {
      throw new Error("Cannot change recurring templates from a past month.");
    }

    const [plan, recurring] = await Promise.all([
      this.requireMonthPlan(month),
      this.loadRecurring()
    ]);
    const target = plan.pockets.find((p) => p.id === pocketId);
    if (!target) {
      throw new Error("Pocket not found.");
    }

    const currentlyRecurring = recurring.pockets.some((t) => t.id === target.id);
    const nextRecurring = !currentlyRecurring;
    const nextRecurringPockets = nextRecurring
      ? [...recurring.pockets, { id: target.id, name: target.name, amount: target.amount }]
      : recurring.pockets.filter((t) => t.id !== target.id);

    const updatedRecurring: RecurringConfig = {
      ...recurring,
      pockets: nextRecurringPockets
    };
    await this.saveRecurring(updatedRecurring);
    await this.syncNonPastMonthsRecurringFlags(updatedRecurring);

    const updatedPlan = syncPlanRecurringFlags(plan, updatedRecurring).plan;
    return { plan: updatedPlan, isRecurring: nextRecurring };
  }

  private async syncNonPastMonthsRecurringFlags(
    recurring: RecurringConfig,
    currentMonth: string = getCurrentMonthKey()
  ): Promise<void> {
    const months = this.listAvailableMonths();
    for (const month of months) {
      if (classifyMonth(month, currentMonth) === "past") {
        continue;
      }
      const plan = await this.loadMonthPlan(month);
      if (!plan) {
        continue;
      }
      const synced = syncPlanRecurringFlags(plan, recurring);
      if (synced.changed) {
        await this.saveMonthPlan(synced.plan);
      }
    }
  }

  async refreshMonthFromRecurring(
    month: string
  ): Promise<{ plan: MonthlyPlan; addedCount: number }> {
    const [plan, recurring] = await Promise.all([
      this.requireMonthPlan(month),
      this.loadRecurring()
    ]);
    const merged = mergeMissingRecurringPockets(plan, recurring);
    if (merged.addedCount > 0) {
      await this.saveMonthPlan(merged.plan);
    }
    return merged;
  }

  async deletePocket(
    month: string,
    pocketId: string
  ): Promise<{ plan: MonthlyPlan; trashedExpenses: number }> {
    const plan = await this.requireMonthPlan(month);
    const expenses = await this.loadMonthExpenses(month);
    const linked = expenses.filter((e) => e.pocketId === pocketId);

    for (const item of linked) {
      await this.deleteExpense(item.filePath);
    }

    const updatedPlan: MonthlyPlan = {
      ...plan,
      pockets: plan.pockets.filter((p) => p.id !== pocketId)
    };
    await this.saveMonthPlan(updatedPlan);

    return { plan: updatedPlan, trashedExpenses: linked.length };
  }

  async addExtraIncome(
    month: string,
    amount: MinorUnits,
    note: string
  ): Promise<MonthlyPlan> {
    const plan = await this.requireMonthPlan(month);
    const updated: MonthlyPlan = {
      ...plan,
      extraIncomes: [
        ...plan.extraIncomes,
        {
          id: generateShortId("inc"),
          amount,
          note: note.trim(),
          createdAt: new Date().toISOString()
        }
      ]
    };
    await this.saveMonthPlan(updated);
    return updated;
  }

  async deleteExtraIncome(
    month: string,
    extraIncomeId: string
  ): Promise<MonthlyPlan> {
    const plan = await this.requireMonthPlan(month);
    const updated: MonthlyPlan = {
      ...plan,
      extraIncomes: plan.extraIncomes.filter((entry) => entry.id !== extraIncomeId)
    };
    await this.saveMonthPlan(updated);
    return updated;
  }

  async updateBaseIncome(
    month: string,
    newBaseIncome: MinorUnits
  ): Promise<MonthlyPlan> {
    const plan = await this.requireMonthPlan(month);
    const updated: MonthlyPlan = {
      ...plan,
      baseIncome: newBaseIncome
    };
    await this.saveMonthPlan(updated);
    return updated;
  }

  async updateDefaultIncome(amount: MinorUnits): Promise<RecurringConfig> {
    const recurring = await this.loadRecurring();
    const updated: RecurringConfig = {
      ...recurring,
      defaultIncome: amount
    };
    await this.saveRecurring(updated);
    return updated;
  }

  async addRecurringPocket(name: string, amount: MinorUnits): Promise<RecurringConfig> {
    const recurring = await this.loadRecurring();
    const updated: RecurringConfig = {
      ...recurring,
      pockets: [
        ...recurring.pockets,
        { id: generateShortId("pkt"), name: name.trim(), amount }
      ]
    };
    await this.saveRecurring(updated);
    return updated;
  }

  async updateRecurringPocket(
    id: string,
    name: string,
    amount: MinorUnits
  ): Promise<RecurringConfig> {
    const recurring = await this.loadRecurring();
    const updated: RecurringConfig = {
      ...recurring,
      pockets: recurring.pockets.map((p) =>
        p.id === id ? { ...p, name: name.trim(), amount } : p
      )
    };
    await this.saveRecurring(updated);
    return updated;
  }

  async deleteRecurringPocket(id: string): Promise<RecurringConfig> {
    const recurring = await this.loadRecurring();
    const updated: RecurringConfig = {
      ...recurring,
      pockets: recurring.pockets.filter((p) => p.id !== id)
    };
    await this.saveRecurring(updated);
    await this.syncNonPastMonthsRecurringFlags(updated);
    return updated;
  }

  async loadFundsConfig(): Promise<FundsConfig> {
    const file = this.app.vault.getAbstractFileByPath(this.getFundsConfigPath());
    if (!(file instanceof TFile)) {
      return { funds: [] };
    }
    const content = await this.app.vault.read(file);
    return parseFundsMarkdown(content);
  }

  async saveFundsConfig(config: FundsConfig): Promise<void> {
    const content = serializeFundsMarkdown(config, this.getMoneyFormatOptions(false));
    await this.writeTextFile(this.getFundsConfigPath(), content);
  }

  async loadFundTransactions(): Promise<FundTransaction[]> {
    const folder = this.app.vault.getAbstractFileByPath(this.getFundTransactionsFolderPath());
    if (!(folder instanceof TFolder)) {
      return [];
    }

    const entries: FundTransaction[] = [];
    for (const child of folder.children) {
      if (child instanceof TFile && child.extension === "md") {
        const content = await this.app.vault.read(child);
        const parsed = parseFundTransactionMarkdown(content, child.path);
        if (parsed) {
          entries.push(parsed);
        }
      }
    }
    return entries;
  }

  async loadFundsData(): Promise<{ config: FundsConfig; transactions: FundTransaction[] }> {
    const [config, transactions] = await Promise.all([
      this.loadFundsConfig(),
      this.loadFundTransactions()
    ]);
    return { config, transactions };
  }

  async addFund(name: string, target?: MinorUnits): Promise<Fund> {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error("Enter a fund name.");
    }

    const config = await this.loadFundsConfig();
    const newFund: Fund = {
      id: generateShortId("fnd"),
      name: trimmed
    };
    if (target !== undefined && target > 0) {
      newFund.target = target;
    }

    await this.saveFundsConfig({
      funds: [...config.funds, newFund]
    });
    return newFund;
  }

  async updateFund(
    fundId: string,
    name: string,
    target?: MinorUnits
  ): Promise<FundsConfig> {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error("Enter a fund name.");
    }

    const config = await this.loadFundsConfig();
    const exists = config.funds.some((f) => f.id === fundId);
    if (!exists) {
      throw new Error("Fund not found.");
    }

    const updated: FundsConfig = {
      funds: config.funds.map((f) => {
        if (f.id !== fundId) {
          return f;
        }
        const next: Fund = { id: f.id, name: trimmed };
        if (target !== undefined && target > 0) {
          next.target = target;
        }
        return next;
      })
    };
    await this.saveFundsConfig(updated);
    return updated;
  }

  async deleteFund(fundId: string): Promise<FundsConfig> {
    const { config, transactions } = await this.loadFundsData();
    const overview = computeFundsSummary(config, transactions);
    const summary = overview.funds.find((f) => f.fund.id === fundId);
    if (!summary) {
      throw new Error("Fund not found.");
    }

    const check = canDeleteFund(summary);
    if (!check.ok) {
      throw new Error(check.reason);
    }

    const updated: FundsConfig = {
      funds: config.funds.filter((f) => f.id !== fundId)
    };
    await this.saveFundsConfig(updated);
    return updated;
  }

  async addFundTransaction(
    input: Omit<FundTransaction, "filePath" | "createdAt">
  ): Promise<FundTransaction> {
    if (input.amount <= 0) {
      throw new Error("Amount must be greater than 0.");
    }

    if (input.type === "fund_to_month") {
      if (!input.month || !this.hasMonthPlan(input.month)) {
        throw new Error("Selected month does not exist.");
      }
      if (!input.fromFundId) {
        throw new Error("Source fund is required.");
      }
    } else if (input.type === "month_to_fund") {
      if (!input.month) {
        throw new Error("Source month is required.");
      }
      if (!input.toFundId) {
        throw new Error("Destination fund is required.");
      }
    } else if (input.type === "fund_to_fund") {
      if (!input.fromFundId || !input.toFundId) {
        throw new Error("Both source and destination funds are required.");
      }
      if (input.fromFundId === input.toFundId) {
        throw new Error("Choose two different funds.");
      }
    } else if (input.type === "deposit") {
      if (!input.toFundId) {
        throw new Error("Destination fund is required.");
      }
    } else if (input.type === "withdraw") {
      if (!input.fromFundId) {
        throw new Error("Source fund is required.");
      }
    }

    if (
      (input.type === "fund_to_month" ||
        input.type === "fund_to_fund" ||
        input.type === "withdraw") &&
      input.fromFundId
    ) {
      const { config, transactions } = await this.loadFundsData();
      const overview = computeFundsSummary(config, transactions);
      const source = overview.funds.find((f) => f.fund.id === input.fromFundId);
      if (!source) {
        throw new Error("Source fund not found.");
      }
      if (input.amount > source.balance) {
        throw new Error(`Amount exceeds "${source.fund.name}" balance.`);
      }
    }

    const txFolder = this.getFundTransactionsFolderPath();
    await this.ensureFolder(txFolder);

    const now = new Date();
    const createdAt = now.toISOString();

    let filePath = "";
    for (let attempt = 0; attempt < 5; attempt++) {
      const filename = buildFundTransactionFilename(now, generateRandomChars(4));
      const candidate = normalizePath(`${txFolder}/${filename}`);
      if (!this.app.vault.getAbstractFileByPath(candidate)) {
        filePath = candidate;
        break;
      }
    }

    if (!filePath) {
      const fallbackName = buildFundTransactionFilename(now, generateRandomChars(8));
      filePath = normalizePath(`${txFolder}/${fallbackName}`);
    }

    const trimmedNote = input.note.trim();
    const payload: Omit<FundTransaction, "filePath"> = {
      ...input,
      note: trimmedNote,
      createdAt
    };

    const content = serializeFundTransactionMarkdown(
      payload,
      this.getMoneyFormatOptions(false),
      this.getSettings().timeFormat
    );

    await this.app.vault.create(filePath, content);

    return {
      filePath,
      ...payload
    };
  }

  async deleteFundTransaction(filePath: string): Promise<void> {
    const normalized = normalizePath(filePath);
    const file = this.app.vault.getAbstractFileByPath(normalized);
    if (!(file instanceof TFile)) {
      return;
    }

    const { config, transactions } = await this.loadFundsData();
    const check = canDeleteFundTransaction(config, transactions, normalized);
    if (!check.ok) {
      throw new Error(
        `Cannot delete this entry because "${check.fundName}" would drop below 0.`
      );
    }

    await this.app.fileManager.trashFile(file);
  }
}
