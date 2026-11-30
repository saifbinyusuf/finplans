import { type App, Modal, Notice } from "obsidian";
import {
  MONTH_NAMES,
  buildMonthKey,
  formatMonthLabel,
  parseMonthKey
} from "../logic/budget";

/**
 * Modal for moving an existing month (folder + plan.md + expenses) to a different
 * `YYYY-MM`, preventing duplicates against already-created months.
 */
export class ChangeMonthModal extends Modal {
  private isSubmitting = false;

  constructor(
    app: App,
    private readonly currentMonthKey: string,
    private readonly existingMonths: string[],
    private readonly onConfirm: (newMonth: string) => Promise<void>
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle("Change month");
    this.containerEl.addClass("finplans-modal-container");
    this.modalEl.addClass("finplans-modal");
    this.renderForm();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private renderForm(): void {
    const { contentEl } = this;
    contentEl.empty();

    const parsed = parseMonthKey(this.currentMonthKey);
    const nowYear = new Date().getFullYear();
    const initialYear = parsed?.year ?? nowYear;
    const initialMonthIdx = parsed?.monthIndex ?? new Date().getMonth();

    const form = contentEl.createEl("form", { cls: "finplans-form" });

    form.createDiv({
      cls: "finplans-hint",
      text: `Move ${formatMonthLabel(this.currentMonthKey)} and all of its logged expenses to:`
    });

    const pickerRow = form.createDiv({ cls: "finplans-month-picker-row" });

    const monthField = pickerRow.createDiv({ cls: "finplans-field" });
    monthField.createEl("label", {
      cls: "finplans-label",
      text: "Month",
      attr: { for: "finplans-change-month" }
    });
    const monthSelect = monthField.createEl("select", {
      cls: "finplans-select",
      attr: { id: "finplans-change-month" }
    });
    for (let i = 0; i < MONTH_NAMES.length; i++) {
      const name = MONTH_NAMES[i] ?? "";
      const opt = monthSelect.createEl("option", {
        text: name,
        attr: { value: String(i) }
      });
      if (i === initialMonthIdx) {
        opt.selected = true;
      }
    }

    const yearField = pickerRow.createDiv({ cls: "finplans-field" });
    yearField.createEl("label", {
      cls: "finplans-label",
      text: "Year",
      attr: { for: "finplans-change-year" }
    });
    const yearSelect = yearField.createEl("select", {
      cls: "finplans-select",
      attr: { id: "finplans-change-year" }
    });
    const minYear = Math.min(nowYear, initialYear) - 5;
    const maxYear = Math.max(nowYear, initialYear) + 5;
    for (let y = minYear; y <= maxYear; y++) {
      const opt = yearSelect.createEl("option", {
        text: String(y),
        attr: { value: String(y) }
      });
      if (y === initialYear) {
        opt.selected = true;
      }
    }

    const errorEl = form.createDiv({ cls: "finplans-form-error" });

    const actions = form.createDiv({
      cls: "finplans-modal-actions finplans-modal-actions-split"
    });
    const cancelBtn = actions.createEl("button", {
      cls: "finplans-btn-secondary",
      text: "Cancel",
      attr: { type: "button" }
    });
    cancelBtn.addEventListener("click", () => {
      this.close();
    });

    const submitBtn = actions.createEl("button", {
      cls: "mod-cta finplans-btn-primary",
      text: "Move month",
      attr: { type: "submit" }
    });

    const existingSet = new Set(this.existingMonths);

    const getSelectedKey = (): string => {
      const y = Number.parseInt(yearSelect.value, 10);
      const m = Number.parseInt(monthSelect.value, 10);
      return buildMonthKey(y, m);
    };

    const validateSelection = (): boolean => {
      const candidate = getSelectedKey();
      if (candidate === this.currentMonthKey) {
        errorEl.setText("Select a different month.");
        submitBtn.disabled = true;
        return false;
      }
      if (existingSet.has(candidate)) {
        errorEl.setText(`${formatMonthLabel(candidate)} already exists.`);
        submitBtn.disabled = true;
        return false;
      }
      errorEl.setText("");
      submitBtn.disabled = this.isSubmitting;
      return true;
    };

    monthSelect.addEventListener("change", validateSelection);
    yearSelect.addEventListener("change", validateSelection);
    validateSelection();

    form.addEventListener("submit", (evt) => {
      evt.preventDefault();
      if (this.isSubmitting || !validateSelection()) {
        return;
      }

      const targetMonth = getSelectedKey();
      this.isSubmitting = true;
      submitBtn.disabled = true;

      void (async () => {
        try {
          await this.onConfirm(targetMonth);
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to change month.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });
  }
}
