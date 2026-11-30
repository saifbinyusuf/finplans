import {
  type App,
  PluginSettingTab,
  Setting,
  type SettingDefinitionItem,
  normalizePath
} from "obsidian";
import type FinPlansPlugin from "./main";

export class FinPlansSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: FinPlansPlugin) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        type: "group",
        heading: "Storage",
        items: [
          {
            name: "Data folder",
            desc: "Vault folder where monthly plans, recurring templates, and expense notes are stored.",
            control: {
              type: "text",
              key: "rootFolder",
              defaultValue: "FinPlans",
              placeholder: "FinPlans"
            }
          }
        ]
      },
      {
        type: "group",
        heading: "Display",
        items: [
          {
            name: "Currency symbol",
            desc: "Prefix symbol shown before monetary amounts.",
            control: {
              type: "text",
              key: "currencySymbol",
              defaultValue: "৳",
              placeholder: "৳"
            }
          }
        ]
      }
    ];
  }

  getControlValue(key: string): unknown {
    if (key === "rootFolder") {
      return this.plugin.settings.rootFolder;
    }
    if (key === "currencySymbol") {
      return this.plugin.settings.currencySymbol;
    }
    return undefined;
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const str = typeof value === "string" ? value.trim() : "";
    if (key === "rootFolder") {
      this.plugin.settings.rootFolder = str ? normalizePath(str) : "FinPlans";
      await this.plugin.saveSettings();
    } else if (key === "currencySymbol") {
      this.plugin.settings.currencySymbol = str || "৳";
      await this.plugin.saveSettings();
    }
  }

  /** Fallback renderer for Obsidian versions prior to 1.13.0. */
  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("Storage").setHeading();

    new Setting(containerEl)
      .setName("Data folder")
      .setDesc("Vault folder where monthly plans, recurring templates, and expense notes are stored.")
      .addText((text) => {
        text
          .setPlaceholder("FinPlans")
          .setValue(this.plugin.settings.rootFolder)
          .onChange(async (value) => {
            await this.setControlValue("rootFolder", value);
          });
      });

    new Setting(containerEl).setName("Display").setHeading();

    new Setting(containerEl)
      .setName("Currency symbol")
      .setDesc("Prefix symbol shown before monetary amounts.")
      .addText((text) => {
        text
          .setPlaceholder("৳")
          .setValue(this.plugin.settings.currencySymbol)
          .onChange(async (value) => {
            await this.setControlValue("currencySymbol", value);
          });
      });
  }
}
