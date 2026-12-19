const KEYBOARD_MIN_SHRINK = 120;
const FOCUS_GRACE_MS = 700;

let baselineHeight = 0;

function isTextEntry(el: Element | null): boolean {
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
}

/**
 * Keeps a mobile modal docked at the top only while the on-screen keyboard is
 * open. When the keyboard is dismissed (back gesture, "Done", tapping away)
 * the `is-keyboard-open` class is removed so CSS re-centres the modal.
 */
export function attachKeyboardAwareLayout(containerEl: HTMLElement): void {
  const vv = window.visualViewport;
  let graceUntil = 0;

  const currentHeight = (): number => vv?.height ?? window.innerHeight;
  baselineHeight = Math.max(baselineHeight, currentHeight(), window.innerHeight);

  const update = (): void => {
    if (!containerEl.isConnected) {
      cleanup();
      return;
    }
    baselineHeight = Math.max(baselineHeight, currentHeight());
    const focused = isTextEntry(activeDocument.activeElement);
    const shrunk = currentHeight() < baselineHeight - KEYBOARD_MIN_SHRINK;
    const inGrace = Date.now() < graceUntil;
    containerEl.toggleClass("is-keyboard-open", focused && (shrunk || inGrace));
    // Space the (bottom-anchored) sheet needs to clear an overlaying keyboard.
    const inset = vv
      ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
      : 0;
    containerEl.setCssProps({
      "--finplans-kb": `${inset}px`,
      "--finplans-vvh": `${Math.round(currentHeight())}px`,
    });
  };

  const onFocusIn = (): void => {
    graceUntil = Date.now() + FOCUS_GRACE_MS;
    update();
    window.setTimeout(update, FOCUS_GRACE_MS + 50);
  };
  const onFocusOut = (): void => {
    window.setTimeout(update, 50);
  };

  const cleanup = (): void => {
    vv?.removeEventListener("resize", update);
    window.removeEventListener("resize", update);
    containerEl.removeEventListener("focusin", onFocusIn);
    containerEl.removeEventListener("focusout", onFocusOut);
  };

  vv?.addEventListener("resize", update);
  window.addEventListener("resize", update);
  containerEl.addEventListener("focusin", onFocusIn);
  containerEl.addEventListener("focusout", onFocusOut);
  // Autofocus may already have happened before listeners were attached.
  onFocusIn();
}
