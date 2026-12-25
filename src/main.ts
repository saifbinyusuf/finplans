import { Plugin, type WorkspaceLeaf } from "obsidian";
import { registerFinPlansIcons } from "./icons";
import { normalizeExpenseCategories } from "./logic/categories";
import {
  FinPlansSettingTab,
  type FinPlansSettingKey,
  applyFinPlansSetting
} from "./settings";
import { VaultStore } from "./storage/vaultStore";
import { DEFAULT_SETTINGS, type FinPlansSettings } from "./types";
import { FinPlansView, VIEW_TYPE_FINPLANS } from "./views/FinPlansView";

export default class FinPlansPlugin extends Plugin {
  settings: FinPlansSettings = { ...DEFAULT_SETTINGS };
  store!: VaultStore;
  private refreshTimer: number | null = null;
  private settingTab: FinPlansSettingTab | null = null;

  async onload(): Promise<void> {
    registerFinPlansIcons();
    await this.loadSettings();
    this.store = new VaultStore(this.app, () => this.settings);

    this.registerView(
      VIEW_TYPE_FINPLANS,
      (leaf) =>
        new FinPlansView(leaf, this.store, (key, value, excludeLeaf) =>
          this.updateSetting(key, value, excludeLeaf)
        )
    );

    this.addRibbonIcon("wallet", "Open FinPlans", () => {
      void this.activateView();
    });

    this.addCommand({
      id: "open-budget",
      name: "Open monthly budget",
      icon: "wallet",
      callback: () => {
        void this.activateView();
      }
    });

    this.settingTab = new FinPlansSettingTab(this.app, this);
    this.addSettingTab(this.settingTab);

    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (this.store.isFinPlansPath(file.path)) {
          this.scheduleRefresh();
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (this.store.isFinPlansPath(file.path)) {
          this.scheduleRefresh();
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (this.store.isFinPlansPath(file.path)) {
          this.scheduleRefresh();
        }
      })
    );
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (this.store.isFinPlansPath(file.path) || this.store.isFinPlansPath(oldPath)) {
          this.scheduleRefresh();
        }
      })
    );

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", (leaf) => {
        this.syncActiveViewBodyClass(leaf);
      })
    );
    this.registerEvent(
      this.app.workspace.on("layout-change", () => {
        this.syncActiveViewBodyClass();
      })
    );
    this.app.workspace.onLayoutReady(() => {
      this.syncActiveViewBodyClass();
    });
  }

  onunload(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.settingTab = null;
    this.app.workspace.containerEl.doc.body.removeClass("finplans-active-view");
  }

  async loadSettings(): Promise<void> {
    const loaded: unknown = await this.loadData();
    const record = typeof loaded === "object" && loaded !== null
      ? (loaded as Partial<FinPlansSettings>)
      : {};
    this.settings = {
      rootFolder: typeof record.rootFolder === "string" && record.rootFolder.trim()
        ? record.rootFolder.trim()
        : DEFAULT_SETTINGS.rootFolder,
      currencySymbol: typeof record.currencySymbol === "string" && record.currencySymbol.trim()
        ? record.currencySymbol.trim()
        : DEFAULT_SETTINGS.currencySymbol,
      currencyPosition: record.currencyPosition === "prefix" || record.currencyPosition === "suffix"
        ? record.currencyPosition
        : DEFAULT_SETTINGS.currencyPosition,
      numberGrouping:
        record.numberGrouping === "standard" ||
        record.numberGrouping === "south-asian" ||
        record.numberGrouping === "none"
          ? record.numberGrouping
          : DEFAULT_SETTINGS.numberGrouping,
      decimalDisplay:
        record.decimalDisplay === "auto" ||
        record.decimalDisplay === "always" ||
        record.decimalDisplay === "none"
          ? record.decimalDisplay
          : DEFAULT_SETTINGS.decimalDisplay,
      compactNumbers: typeof record.compactNumbers === "boolean"
        ? record.compactNumbers
        : DEFAULT_SETTINGS.compactNumbers,
      fadeEmptyPockets: typeof record.fadeEmptyPockets === "boolean"
        ? record.fadeEmptyPockets
        : DEFAULT_SETTINGS.fadeEmptyPockets,
      showProgressBars: typeof record.showProgressBars === "boolean"
        ? record.showProgressBars
        : DEFAULT_SETTINGS.showProgressBars,
      timeFormat: record.timeFormat === "12h" || record.timeFormat === "24h"
        ? record.timeFormat
        : DEFAULT_SETTINGS.timeFormat,
      expenseCategories: normalizeExpenseCategories(record.expenseCategories),
      expenseMapView: record.expenseMapView === "pockets" ? "pockets" : "categories"
    };
  }

  async saveSettings(excludeLeaf?: WorkspaceLeaf): Promise<void> {
    await this.saveData(this.settings);
    this.refreshOpenViews("settings", excludeLeaf);
  }

  async updateSetting(
    key: FinPlansSettingKey,
    value: unknown,
    excludeLeaf?: WorkspaceLeaf
  ): Promise<void> {
    if (!applyFinPlansSetting(this.settings, key, value)) {
      return;
    }
    await this.saveSettings(excludeLeaf);
    if (key === "expenseCategories") {
      this.settingTab?.refreshDefinitions();
    }
  }

  async activateView(): Promise<void> {
    const { workspace } = this.app;
    const existingLeaves = workspace.getLeavesOfType(VIEW_TYPE_FINPLANS);
    const leaf = existingLeaves[0] ?? workspace.getLeaf(false);

    if (!existingLeaves[0]) {
      await leaf.setViewState({
        type: VIEW_TYPE_FINPLANS,
        active: true
      });
    }

    await workspace.revealLeaf(leaf);
  }

  private syncActiveViewBodyClass(leaf?: WorkspaceLeaf | null): void {
    const isActive = leaf !== undefined
      ? leaf?.view instanceof FinPlansView
      : this.app.workspace.getActiveViewOfType(FinPlansView) !== null;
    this.app.workspace.containerEl.doc.body.toggleClass("finplans-active-view", isActive);
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.refreshOpenViews("external");
    }, 300);
  }

  private refreshOpenViews(
    source: "external" | "settings" = "external",
    excludeLeaf?: WorkspaceLeaf
  ): void {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_FINPLANS);
    for (const leaf of leaves) {
      if (leaf === excludeLeaf) {
        continue;
      }
      if (leaf.view instanceof FinPlansView) {
        void leaf.view.refresh(source);
      }
    }
  }
}
