import { type App, Modal, Notice } from "obsidian";

export interface ConfirmDeleteOptions {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

/** Confirmation dialog for destructive actions like deleting a pocket or template. */
export class ConfirmDeleteModal extends Modal {
  private isSubmitting = false;

  constructor(
    app: App,
    private readonly options: ConfirmDeleteOptions
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(this.options.title);
    this.containerEl.addClass("finplans-modal-container");
    this.modalEl.addClass("finplans-modal");

    const { contentEl } = this;
    contentEl.empty();

    contentEl.createEl("p", {
      cls: "finplans-confirm-text",
      text: this.options.message
    });

    const actions = contentEl.createDiv({ cls: "finplans-modal-actions finplans-modal-actions-split" });

    const cancelBtn = actions.createEl("button", {
      cls: "finplans-btn-secondary",
      text: "Cancel",
      attr: { type: "button" }
    });
    cancelBtn.addEventListener("click", () => {
      this.close();
    });

    const confirmBtn = actions.createEl("button", {
      cls: "mod-warning finplans-btn-danger",
      text: this.options.confirmLabel,
      attr: { type: "button" }
    });
    confirmBtn.addEventListener("click", () => {
      if (this.isSubmitting) {
        return;
      }
      this.isSubmitting = true;
      confirmBtn.disabled = true;

      void (async () => {
        try {
          await this.options.onConfirm();
          this.close();
        } catch (err) {
          this.isSubmitting = false;
          confirmBtn.disabled = false;
          const message = err instanceof Error ? err.message : "Delete failed.";
          new Notice(message);
        }
      })();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
