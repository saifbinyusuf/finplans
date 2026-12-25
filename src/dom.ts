type DomWindow = Window & {
  Element: typeof Element;
  HTMLElement: typeof HTMLElement;
  HTMLInputElement: typeof HTMLInputElement;
  HTMLTextAreaElement: typeof HTMLTextAreaElement;
  HTMLSelectElement: typeof HTMLSelectElement;
};

function isNode(value: EventTarget | null | undefined): value is Node {
  return value != null && "nodeType" in value && typeof value.nodeType === "number";
}

function getDomWindow(node: Node): DomWindow {
  return node.win as DomWindow;
}

/** Cross-window safe `Element` check compatible with Obsidian 1.7.2 through 1.16+. */
export function isElement(value: EventTarget | null | undefined): value is Element {
  if (!isNode(value)) {
    return false;
  }
  const win = getDomWindow(value);
  return value instanceof win.Element;
}

/** Cross-window safe `HTMLElement` check compatible with Obsidian 1.7.2 through 1.16+. */
export function isHTMLElement(value: EventTarget | null | undefined): value is HTMLElement {
  if (!isNode(value)) {
    return false;
  }
  const win = getDomWindow(value);
  return value instanceof win.HTMLElement;
}

/** Cross-window safe `HTMLInputElement` check compatible with Obsidian 1.7.2 through 1.16+. */
export function isHTMLInputElement(
  value: EventTarget | null | undefined
): value is HTMLInputElement {
  if (!isNode(value)) {
    return false;
  }
  const win = getDomWindow(value);
  return value instanceof win.HTMLInputElement;
}

/** Cross-window safe `HTMLTextAreaElement` check compatible with Obsidian 1.7.2 through 1.16+. */
export function isHTMLTextAreaElement(
  value: EventTarget | null | undefined
): value is HTMLTextAreaElement {
  if (!isNode(value)) {
    return false;
  }
  const win = getDomWindow(value);
  return value instanceof win.HTMLTextAreaElement;
}

/** Cross-window safe `HTMLSelectElement` check compatible with Obsidian 1.7.2 through 1.16+. */
export function isHTMLSelectElement(
  value: EventTarget | null | undefined
): value is HTMLSelectElement {
  if (!isNode(value)) {
    return false;
  }
  const win = getDomWindow(value);
  return value instanceof win.HTMLSelectElement;
}
