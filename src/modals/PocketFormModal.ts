import {
  attachKeyboardAwareLayout,
  createPinnedModalFooter,
  nextModalFormId
} from "./keyboardLayout";
import { type App, Modal, Notice } from "obsidian";
import { formatInputAmount, parseMoneyInput } from "../logic/money";
import type { MinorUnits } from "../types";
import { attachKeyboardSafeFocus, attachMoneyMathInput } from "./moneyInput";

export type PocketFormConfig =
  | {
      mode: "add-month-pocket";
      title: string;
      allowRecurringToggle: boolean;
      onSubmit: (name: string, amount: MinorUnits, makeRecurring: boolean) => Promise<void>;
    }
  | {
      mode: "rename-pocket";
      title: string;
      initialName: string;
      onSubmit: (newName: string) => Promise<void>;
    }
  | {
      mode: "recurring-pocket";
      title: string;
      initialName?: string;
      initialAmount?: MinorUnits;
      submitLabel?: string;
      onSubmit: (name: string, amount: MinorUnits) => Promise<void>;
    }
  | {
      mode: "amount-only";
      title: string;
      amountLabel: string;
      initialAmount?: MinorUnits;
      submitLabel?: string;
      onSubmit: (amount: MinorUnits) => Promise<void>;
    };

/**
 * Focused form modal for adding a month pocket, renaming a pocket,
 * or creating/editing a recurring pocket template.
 */
export class PocketFormModal extends Modal {
  private isSubmitting = false;
  private stopKeyboardWatch: (() => void) | null = null;

  constructor(
    app: App,
    private readonly currencySymbol: string,
    private readonly config: PocketFormConfig
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(this.config.title);
    this.containerEl.addClass("finplans-modal-container");
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = attachKeyboardAwareLayout(this.containerEl);
    this.modalEl.addClass("finplans-modal", "finplans-modal-pinned");
    this.renderForm();
  }

  onClose(): void {
    this.stopKeyboardWatch?.();
    this.stopKeyboardWatch = null;
    this.contentEl.empty();
  }

  private renderForm(): void {
    const { contentEl } = this;
    contentEl.empty();

    const bodyEl = contentEl.createDiv({ cls: "finplans-modal-body" });
    const formId = nextModalFormId("finplans-pocket-form");
    const form = bodyEl.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    const nameField = form.createDiv({ cls: "finplans-field" });
    if (this.config.mode === "amount-only") {
      nameField.addClass("is-hidden");
    }
    nameField.createEl("label", {
      cls: "finplans-label",
      text: "Pocket name",
      attr: { for: "finplans-pocket-name" }
    });
    const nameInput = nameField.createEl("input", {
      cls: "finplans-input",
      attr: {
        id: "finplans-pocket-name",
        type: "text",
        enterkeyhint: this.config.mode === "rename-pocket" ? "done" : "next",
        placeholder: "Groceries, rent, dining..."
      }
    });
    attachKeyboardSafeFocus(nameInput, nameField);

    if (this.config.mode === "rename-pocket") {
      nameInput.value = this.config.initialName;
    } else if (this.config.mode === "recurring-pocket" && this.config.initialName) {
      nameInput.value = this.config.initialName;
    }

    let amountInput: HTMLInputElement | null = null;
    if (this.config.mode !== "rename-pocket") {
      const amountField = form.createDiv({ cls: "finplans-field" });
      amountField.createEl("label", {
        cls: "finplans-label",
        text: this.config.mode === "amount-only"
          ? this.config.amountLabel
          : this.config.mode === "recurring-pocket"
          ? `Default size (${this.currencySymbol})`
          : `Pocket size (${this.currencySymbol})`,
        attr: { for: "finplans-pocket-amount" }
      });
      amountInput = amountField.createEl("input", {
        cls: "finplans-input finplans-input-lg",
        attr: {
          id: "finplans-pocket-amount",
          type: "text",
          inputmode: "decimal",
          enterkeyhint: "done",
          placeholder: "0"
        }
      });

      if (
        (this.config.mode === "recurring-pocket" || this.config.mode === "amount-only") &&
        this.config.initialAmount !== undefined
      ) {
        amountInput.value = formatInputAmount(this.config.initialAmount);
      }
      attachMoneyMathInput(amountInput, {
        currencySymbol: this.currencySymbol,
        allowZero: true,
        showStandalonePreview: true
      });
    }

    if (amountInput) {
      const targetAmountInput = amountInput;
      nameInput.addEventListener("keydown", (evt) => {
        if (
          !evt.isComposing &&
          evt.key === "Enter" &&
          nameInput.value.trim() !== "" &&
          targetAmountInput.value.trim() === ""
        ) {
          evt.preventDefault();
          targetAmountInput.focus();
        }
      });
    }

    let recurringCheckbox: HTMLInputElement | null = null;
    if (this.config.mode === "add-month-pocket" && this.config.allowRecurringToggle) {
      const toggleRow = form.createEl("label", { cls: "finplans-checkbox-row" });
      recurringCheckbox = toggleRow.createEl("input", {
        attr: { type: "checkbox" }
      });
      toggleRow.createSpan({ text: "Save as recurring template for future months" });
    }

    let submitLabel = "Save";
    if (this.config.mode === "add-month-pocket") {
      submitLabel = "Add pocket";
    } else if (this.config.mode === "rename-pocket") {
      submitLabel = "Save name";
    } else if (this.config.submitLabel) {
      submitLabel = this.config.submitLabel;
    }

    const { errorEl, submitBtn } = createPinnedModalFooter(
      contentEl,
      formId,
      submitLabel
    );

    form.addEventListener("submit", (evt) => {
      evt.preventDefault();
      if (this.isSubmitting) {
        return;
      }

      const trimmedName = nameInput.value.trim();
      if (!trimmedName && this.config.mode !== "amount-only") {
        errorEl.setText("Enter a pocket name.");
        nameInput.focus();
        return;
      }

      let parsedAmount: MinorUnits = 0;
      if (amountInput) {
        const maybeAmount = parseMoneyInput(amountInput.value, {
          allowZero: true,
          currencySymbol: this.currencySymbol
        });
        if (maybeAmount === null) {
          errorEl.setText("Enter a valid non-negative amount.");
          amountInput.focus();
          return;
        }
        parsedAmount = maybeAmount;
      }

      this.isSubmitting = true;
      submitBtn.disabled = true;
      errorEl.setText("");

      void (async () => {
        try {
          if (this.config.mode === "rename-pocket") {
            await this.config.onSubmit(trimmedName);
          } else if (this.config.mode === "amount-only") {
            await this.config.onSubmit(parsedAmount);
          } else if (this.config.mode === "add-month-pocket") {
            await this.config.onSubmit(
              trimmedName,
              parsedAmount,
              recurringCheckbox?.checked ?? false
            );
          } else {
            await this.config.onSubmit(trimmedName, parsedAmount);
          }
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to save pocket.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    window.setTimeout(() => {
      nameInput.focus();
      if (this.config.mode === "rename-pocket") {
        nameInput.select();
      } else if (this.config.mode === "amount-only") {
        const el = this.contentEl.querySelector<HTMLInputElement>("#finplans-pocket-amount");
        el?.focus();
        el?.select();
      }
    }, 0);
  }
}
