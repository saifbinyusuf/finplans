import {
  type App,
  PluginSettingTab,
  Setting,
  type SettingDefinitionItem,
  normalizePath
} from "obsidian";
import type FinPlansPlugin from "./main";
import type {
  CurrencyPosition,
  DecimalDisplay,
  FinPlansSettings,
  NumberGrouping,
  TimeFormat
} from "./types";

export type FinPlansSettingKey = keyof FinPlansSettings;

export const CURRENCY_POSITION_OPTIONS: Record<CurrencyPosition, string> = {
  prefix: "Prefix (৳500)",
  suffix: "Suffix (500 ৳)"
};

export const NUMBER_GROUPING_OPTIONS: Record<NumberGrouping, string> = {
  standard: "Standard (100,000)",
  "south-asian": "South Asian (1,00,000)",
  none: "None (100000)"
};

export const DECIMAL_DISPLAY_OPTIONS: Record<DecimalDisplay, string> = {
  auto: "Auto (hide .00)",
  always: "Always show 2 decimals",
  none: "Whole numbers only"
};

export const TIME_FORMAT_OPTIONS: Record<TimeFormat, string> = {
  "12h": "12-hour (6:30 PM)",
  "24h": "24-hour (18:30)"
};

/** Validates and applies a single FinPlans setting value in place. Returns false if ignored. */
export function applyFinPlansSetting(
  settings: FinPlansSettings,
  key: string,
  value: unknown
): boolean {
  if (key === "rootFolder") {
    const str = typeof value === "string" ? value.trim() : "";
    settings.rootFolder = str ? normalizePath(str) : "FinPlans";
    return true;
  }
  if (key === "currencySymbol") {
    const str = typeof value === "string" ? value.trim() : "";
    settings.currencySymbol = str || "৳";
    return true;
  }
  if (key === "currencyPosition" && (value === "prefix" || value === "suffix")) {
    settings.currencyPosition = value;
    return true;
  }
  if (
    key === "numberGrouping" &&
    (value === "standard" || value === "south-asian" || value === "none")
  ) {
    settings.numberGrouping = value;
    return true;
  }
  if (
    key === "decimalDisplay" &&
    (value === "auto" || value === "always" || value === "none")
  ) {
    settings.decimalDisplay = value;
    return true;
  }
  if (key === "compactNumbers" && typeof value === "boolean") {
    settings.compactNumbers = value;
    return true;
  }
  if (key === "fadeEmptyPockets" && typeof value === "boolean") {
    settings.fadeEmptyPockets = value;
    return true;
  }
  if (key === "showProgressBars" && typeof value === "boolean") {
    settings.showProgressBars = value;
    return true;
  }
  if (key === "timeFormat" && (value === "12h" || value === "24h")) {
    settings.timeFormat = value;
    return true;
  }
  return false;
}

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
        heading: "Currency and numbers",
        items: [
          {
            name: "Currency symbol",
            desc: "Symbol shown next to monetary amounts.",
            control: {
              type: "text",
              key: "currencySymbol",
              defaultValue: "৳",
              placeholder: "৳"
            }
          },
          {
            name: "Currency symbol position",
            desc: "Place the currency symbol before or after the number.",
            control: {
              type: "dropdown",
              key: "currencyPosition",
              defaultValue: "prefix",
              options: CURRENCY_POSITION_OPTIONS
            }
          },
          {
            name: "Number grouping",
            desc: "Choose how thousands commas are placed in displayed amounts.",
            control: {
              type: "dropdown",
              key: "numberGrouping",
              defaultValue: "standard",
              options: NUMBER_GROUPING_OPTIONS
            }
          },
          {
            name: "Decimal display",
            desc: "Control how decimal digits appear on formatted amounts.",
            control: {
              type: "dropdown",
              key: "decimalDisplay",
              defaultValue: "auto",
              options: DECIMAL_DISPLAY_OPTIONS
            }
          },
          {
            name: "Compact numbers",
            desc: "Shorten large amounts (1k, 1.5M) on summary and pocket cards. Detailed lists and files keep exact amounts.",
            control: {
              type: "toggle",
              key: "compactNumbers",
              defaultValue: false
            }
          }
        ]
      },
      {
        type: "group",
        heading: "Interface",
        items: [
          {
            name: "Fade empty pockets",
            desc: "Fade pockets with 0 remaining and move them to the bottom of the list.",
            control: {
              type: "toggle",
              key: "fadeEmptyPockets",
              defaultValue: true
            }
          },
          {
            name: "Show progress bars",
            desc: "Show a spent-to-budget progress bar on each pocket card.",
            control: {
              type: "toggle",
              key: "showProgressBars",
              defaultValue: true
            }
          },
          {
            name: "Time format",
            desc: "Choose 12-hour or 24-hour timestamps for logged entries.",
            control: {
              type: "dropdown",
              key: "timeFormat",
              defaultValue: "12h",
              options: TIME_FORMAT_OPTIONS
            }
          }
        ]
      }
    ];
  }

  getControlValue(key: string): unknown {
    switch (key) {
      case "rootFolder":
        return this.plugin.settings.rootFolder;
      case "currencySymbol":
        return this.plugin.settings.currencySymbol;
      case "currencyPosition":
        return this.plugin.settings.currencyPosition;
      case "numberGrouping":
        return this.plugin.settings.numberGrouping;
      case "decimalDisplay":
        return this.plugin.settings.decimalDisplay;
      case "compactNumbers":
        return this.plugin.settings.compactNumbers;
      case "fadeEmptyPockets":
        return this.plugin.settings.fadeEmptyPockets;
      case "showProgressBars":
        return this.plugin.settings.showProgressBars;
      case "timeFormat":
        return this.plugin.settings.timeFormat;
      default:
        return undefined;
    }
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    if (!applyFinPlansSetting(this.plugin.settings, key, value)) {
      return;
    }

    await this.plugin.saveSettings();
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

    new Setting(containerEl).setName("Currency and numbers").setHeading();

    new Setting(containerEl)
      .setName("Currency symbol")
      .setDesc("Symbol shown next to monetary amounts.")
      .addText((text) => {
        text
          .setPlaceholder("৳")
          .setValue(this.plugin.settings.currencySymbol)
          .onChange(async (value) => {
            await this.setControlValue("currencySymbol", value);
          });
      });

    new Setting(containerEl)
      .setName("Currency symbol position")
      .setDesc("Place the currency symbol before or after the number.")
      .addDropdown((dropdown) => {
        dropdown
          .addOptions(CURRENCY_POSITION_OPTIONS)
          .setValue(this.plugin.settings.currencyPosition)
          .onChange(async (value) => {
            await this.setControlValue("currencyPosition", value);
          });
      });

    new Setting(containerEl)
      .setName("Number grouping")
      .setDesc("Choose how thousands commas are placed in displayed amounts.")
      .addDropdown((dropdown) => {
        dropdown
          .addOptions(NUMBER_GROUPING_OPTIONS)
          .setValue(this.plugin.settings.numberGrouping)
          .onChange(async (value) => {
            await this.setControlValue("numberGrouping", value);
          });
      });

    new Setting(containerEl)
      .setName("Decimal display")
      .setDesc("Control how decimal digits appear on formatted amounts.")
      .addDropdown((dropdown) => {
        dropdown
          .addOptions(DECIMAL_DISPLAY_OPTIONS)
          .setValue(this.plugin.settings.decimalDisplay)
          .onChange(async (value) => {
            await this.setControlValue("decimalDisplay", value);
          });
      });

    new Setting(containerEl)
      .setName("Compact numbers")
      .setDesc("Shorten large amounts (1k, 1.5M) on summary and pocket cards. Detailed lists and files keep exact amounts.")
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.compactNumbers)
          .onChange(async (value) => {
            await this.setControlValue("compactNumbers", value);
          });
      });

    new Setting(containerEl).setName("Interface").setHeading();

    new Setting(containerEl)
      .setName("Fade empty pockets")
      .setDesc("Fade pockets with 0 remaining and move them to the bottom of the list.")
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.fadeEmptyPockets)
          .onChange(async (value) => {
            await this.setControlValue("fadeEmptyPockets", value);
          });
      });

    new Setting(containerEl)
      .setName("Show progress bars")
      .setDesc("Show a spent-to-budget progress bar on each pocket card.")
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.settings.showProgressBars)
          .onChange(async (value) => {
            await this.setControlValue("showProgressBars", value);
          });
      });

    new Setting(containerEl)
      .setName("Time format")
      .setDesc("Choose 12-hour or 24-hour timestamps for logged entries.")
      .addDropdown((dropdown) => {
        dropdown
          .addOptions(TIME_FORMAT_OPTIONS)
          .setValue(this.plugin.settings.timeFormat)
          .onChange(async (value) => {
            await this.setControlValue("timeFormat", value);
          });
      });
  }
}
