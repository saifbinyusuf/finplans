const KEYBOARD_MIN_SHRINK = 120;

let baselineHeight = 0;

function isTextEntry(el: Element | null): boolean {
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA");
}

/**
 * Floats a mobile modal up to the top while a text field is focused (so it
 * stays visible above the on-screen keyboard), and re-centres it once the
 * keyboard is observed closing or the field loses focus.
 *
 * Fail-safe: if keyboard size changes cannot be detected, the modal simply
 * stays docked at the top while editing, which is the original behaviour.
 */
export function attachKeyboardAwareLayout(containerEl: HTMLElement): void {
  const vv = window.visualViewport;
  let keyboardSeenOpen = false;

  const currentHeight = (): number => vv?.height ?? window.innerHeight;
  baselineHeight = Math.max(baselineHeight, currentHeight(), window.innerHeight);

  const setDocked = (docked: boolean): void => {
    containerEl.toggleClass("is-keyboard-open", docked);
  };

  const onResize = (): void => {
    if (!containerEl.isConnected) {
      cleanup();
      return;
    }
    const height = currentHeight();
    baselineHeight = Math.max(baselineHeight, height);
    const shrunk = height < baselineHeight - KEYBOARD_MIN_SHRINK;
    if (shrunk) {
      keyboardSeenOpen = true;
      setDocked(true);
    } else if (keyboardSeenOpen) {
      // Keyboard was open and has now been dismissed.
      keyboardSeenOpen = false;
      setDocked(false);
    }
  };

  const onFocusIn = (): void => {
    if (isTextEntry(activeDocument.activeElement)) {
      setDocked(true);
    }
  };

  const onFocusOut = (): void => {
    window.setTimeout(() => {
      if (!isTextEntry(activeDocument.activeElement)) {
        keyboardSeenOpen = false;
        setDocked(false);
      }
    }, 80);
  };

  const cleanup = (): void => {
    vv?.removeEventListener("resize", onResize);
    window.removeEventListener("resize", onResize);
    containerEl.removeEventListener("focusin", onFocusIn);
    containerEl.removeEventListener("focusout", onFocusOut);
  };

  vv?.addEventListener("resize", onResize);
  window.addEventListener("resize", onResize);
  containerEl.addEventListener("focusin", onFocusIn);
  containerEl.addEventListener("focusout", onFocusOut);
  // Autofocus may already have happened before listeners were attached.
  onFocusIn();
}
