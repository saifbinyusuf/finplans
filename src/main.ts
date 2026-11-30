import { Plugin } from "obsidian";
import { FinPlansSettingTab } from "./settings";
import { VaultStore } from "./storage/vaultStore";
import { DEFAULT_SETTINGS, type FinPlansSettings } from "./types";
import { FinPlansView, VIEW_TYPE_FINPLANS } from "./views/FinPlansView";

export default class FinPlansPlugin extends Plugin {
  settings: FinPlansSettings = { ...DEFAULT_SETTINGS };
  store!: VaultStore;
  private refreshTimer: number | null = null;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.store = new VaultStore(this.app, () => this.settings);

    this.registerView(
      VIEW_TYPE_FINPLANS,
      (leaf) => new FinPlansView(leaf, this.store)
    );

    this.addRibbonIcon("wallet", "Open FinPlans", () => {
      void this.activateView();
    });

    this.addCommand({
      id: "open-budget",
      name: "Open monthly budget",
      callback: () => {
        void this.activateView();
      }
    });

    this.addSettingTab(new FinPlansSettingTab(this.app, this));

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
  }

  onunload(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
      this.refreshTimer = null;
    }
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
        : DEFAULT_SETTINGS.currencySymbol
    };
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.refreshOpenViews();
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

  private scheduleRefresh(): void {
    if (this.refreshTimer !== null) {
      window.clearTimeout(this.refreshTimer);
    }
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.refreshOpenViews();
    }, 300);
  }

  private refreshOpenViews(): void {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_FINPLANS);
    for (const leaf of leaves) {
      if (leaf.view instanceof FinPlansView) {
        void leaf.view.refresh();
      }
    }
  }
}
