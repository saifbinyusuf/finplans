const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";

function isNode(value: EventTarget | null | undefined): value is Node {
  return value != null && "nodeType" in value && typeof value.nodeType === "number";
}

/** Cross-window safe `Element` check using W3C DOM `nodeType` (no `instanceof` or deprecated `.instanceOf()`). */
export function isElement(value: EventTarget | null | undefined): value is Element {
  return isNode(value) && value.nodeType === 1;
}

/** Cross-window safe `HTMLElement` check using W3C DOM `nodeType` and HTML namespace. */
export function isHTMLElement(value: EventTarget | null | undefined): value is HTMLElement {
  return isElement(value) && value.namespaceURI === HTML_NAMESPACE;
}

/** Cross-window safe `HTMLInputElement` check. */
export function isHTMLInputElement(
  value: EventTarget | null | undefined
): value is HTMLInputElement {
  return isHTMLElement(value) && value.tagName === "INPUT";
}

/** Cross-window safe `HTMLTextAreaElement` check. */
export function isHTMLTextAreaElement(
  value: EventTarget | null | undefined
): value is HTMLTextAreaElement {
  return isHTMLElement(value) && value.tagName === "TEXTAREA";
}

/** Cross-window safe `HTMLSelectElement` check. */
export function isHTMLSelectElement(
  value: EventTarget | null | undefined
): value is HTMLSelectElement {
  return isHTMLElement(value) && value.tagName === "SELECT";
}
