import {
  attachKeyboardAwareLayout,
  createPinnedModalFooter,
  nextModalFormId
} from "./keyboardLayout";
import { type App, Modal, Notice } from "obsidian";
import { formatInputAmount, parseMoneyInput } from "../logic/money";
import type { MinorUnits } from "../types";
import { attachKeyboardSafeFocus, attachMoneyMathInput } from "./moneyInput";

export interface FundFormConfig {
  mode: "create" | "edit";
  title: string;
  initialName?: string;
  initialTarget?: MinorUnits;
  submitLabel?: string;
  onSubmit: (name: string, target?: MinorUnits) => Promise<void>;
}

/** Focused modal for creating or editing a global fund with an optional target goal. */
export class FundFormModal extends Modal {
  private isSubmitting = false;
  private stopKeyboardWatch: (() => void) | null = null;

  constructor(
    app: App,
    private readonly currencySymbol: string,
    private readonly config: FundFormConfig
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
    const formId = nextModalFormId("finplans-fund-form");
    const form = bodyEl.createEl("form", {
      cls: "finplans-form",
      attr: { id: formId }
    });

    const nameField = form.createDiv({ cls: "finplans-field" });
    nameField.createEl("label", {
      cls: "finplans-label",
      text: "Fund name",
      attr: { for: "finplans-fund-name" }
    });
    const nameInput = nameField.createEl("input", {
      cls: "finplans-input",
      attr: {
        id: "finplans-fund-name",
        type: "text",
        enterkeyhint: "next",
        placeholder: "New home, emergency fund, travel..."
      }
    });
    if (this.config.initialName) {
      nameInput.value = this.config.initialName;
    }
    attachKeyboardSafeFocus(nameInput, nameField);

    const targetField = form.createDiv({ cls: "finplans-field" });
    targetField.createEl("label", {
      cls: "finplans-label",
      text: `Target amount (${this.currencySymbol}, optional)`,
      attr: { for: "finplans-fund-target" }
    });
    const targetInput = targetField.createEl("input", {
      cls: "finplans-input finplans-input-lg",
      attr: {
        id: "finplans-fund-target",
        type: "text",
        inputmode: "decimal",
        enterkeyhint: "done",
        placeholder: "Leave blank for no target"
      }
    });
    if (this.config.initialTarget !== undefined && this.config.initialTarget > 0) {
      targetInput.value = formatInputAmount(this.config.initialTarget);
    }
    attachMoneyMathInput(targetInput, {
      currencySymbol: this.currencySymbol,
      allowZero: false,
      showStandalonePreview: true
    });

    nameInput.addEventListener("keydown", (evt) => {
      if (
        !evt.isComposing &&
        evt.key === "Enter" &&
        nameInput.value.trim() !== "" &&
        targetInput.value.trim() === ""
      ) {
        evt.preventDefault();
        targetInput.focus();
      }
    });

    const submitLabel = this.config.submitLabel ??
      (this.config.mode === "create" ? "Create fund" : "Save fund");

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
      if (!trimmedName) {
        errorEl.setText("Enter a fund name.");
        nameInput.focus();
        return;
      }

      let target: MinorUnits | undefined;
      const rawTarget = targetInput.value.trim();
      if (rawTarget) {
        const parsedTarget = parseMoneyInput(rawTarget, {
          allowZero: false,
          currencySymbol: this.currencySymbol
        });
        if (parsedTarget === null) {
          errorEl.setText("Enter a target greater than 0, or leave it blank.");
          targetInput.focus();
          return;
        }
        target = parsedTarget;
      }

      this.isSubmitting = true;
      submitBtn.disabled = true;
      errorEl.setText("");

      void (async () => {
        try {
          await this.config.onSubmit(trimmedName, target);
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          submitBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Failed to save fund.";
          errorEl.setText(message);
          new Notice(message);
        }
      })();
    });

    window.setTimeout(() => {
      nameInput.focus();
      if (this.config.mode === "edit") {
        nameInput.select();
      }
    }, 0);
  }
}
