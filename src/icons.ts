import { addIcon } from "obsidian";

export const ICON_FUNDS_CHEST = "finplans-chest";

/**
 * Registers custom Lucide-style icons used by FinPlans.
 * Obsidian's `addIcon` renders inside a `0 0 100 100` viewBox, so the 24x24
 * Lucide geometry is scaled by `100 / 24` (`4.16667`).
 */
export function registerFinPlansIcons(): void {
  addIcon(
    ICON_FUNDS_CHEST,
    `<g transform="scale(4.16667)" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
      `<path d="M2 10V8a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v2"/>` +
      `<path d="M2 10h8"/>` +
      `<path d="M14 10h8"/>` +
      `<rect x="10" y="8" width="4" height="5" rx="1"/>` +
      `<path d="M3 10v8a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8"/>` +
      `<path d="M7 4v16"/>` +
      `<path d="M17 4v16"/>` +
      `</g>`
  );
}
