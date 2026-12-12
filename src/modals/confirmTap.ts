import { setIcon } from "obsidian";

/**
 * Wires a trash button for two-tap deletion: the first tap arms it (shows a red
 * "Delete" label for a few seconds), the second tap runs `onConfirm`.
 */
export function attachTwoTapConfirm(
  button: HTMLButtonElement,
  onConfirm: () => void,
  armedMs = 3000
): void {
  let timer: number | null = null;
  const originalLabel = button.getAttribute("aria-label") ?? "Delete";

  const disarm = (): void => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    button.removeClass("is-armed");
    button.empty();
    setIcon(button, "trash-2");
    button.setAttr("aria-label", originalLabel);
  };

  button.addEventListener("click", (evt) => {
    evt.stopPropagation();
    if (timer === null) {
      button.addClass("is-armed");
      button.empty();
      button.createSpan({ text: "Delete" });
      button.setAttr("aria-label", "Tap again to confirm delete");
      timer = window.setTimeout(disarm, armedMs);
      return;
    }
    window.clearTimeout(timer);
    timer = null;
    onConfirm();
  });
  button.addEventListener("blur", () => {
    if (timer !== null) {
      disarm();
    }
  });
}
