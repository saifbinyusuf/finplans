# FinPlans — Obsidian Plugin Agent Rules

## Product Scope (Strict)
FinPlans is a minimalist, mobile-first monthly budgeting plugin for Obsidian. Do NOT add bank imports, 50/30/20 buckets, charts, multi-account ledgers, bill reminders, or automatic cross-month rollovers.

Core user workflow:
1. **Month Start & Recurring Setup:** Standard calendar months (`YYYY-MM`), starting fresh each month with zero rollover. When the current month's `plan.md` does not yet exist, Home opens Start-of-month setup pre-filled from `recurring.md`. Recurring pockets are managed separately as templates and pre-fill new months; one-off pockets can be added for the current month only. Editing a recurring pocket's size or name on Home only affects that month (templates are edited in the Recurring view for future months).
2. **Summary Header (Home View):** Always show:
   - **Income** (`base_income + sum(extra_incomes) + sum(fund_to_month) - sum(month_to_fund)`; tappable: opens a segmented 3-option modal → *Add*, *Move to fund*, or *Change base* with unified extra income and fund transfer activity and entry removal)
   - **Unallocated** (`Total Income - Sum of all pocket sizes`; tappable: opens the Income modal on *Move to fund*; negative values shown in error color)
   - **Total remaining** (on phone widths the label may be shortened to "Remaining"; `Sum of all pocket remainders`, where `pocket remainder = pocket size - pocket spent`; excludes Unallocated; tappable: opens the **See expenses** sub-view; overspent pockets reduce Total remaining and show in error color)
3. **Expense Pocket Interactions (Strict Separation):**
   - **Default tap on a pocket card:** Opens a clean segmented 2-option modal ONLY, defaulting to *Add expense* (auto-focused numeric input + optional short note, auto-timestamped) with a 1-tap switch to *Change pocket size*.
   - **3-dots (`⋮`) button on the pocket card:** Must call `event.stopPropagation()` so it never triggers the card tap, and opens a native Obsidian `Menu` with secondary actions: *Edit pocket name*, *Manage expenses* (view/delete individual expenses), *Toggle recurring template* (current month only), and *Delete pocket* (confirms first, showing linked expense count, then trashes linked expense files via `app.fileManager.trashFile()`).
4. **Funds, See Expenses, History & Recurring Views:** Accessible via minimal header icon buttons, interactive summary cards, and the month `⋮` menu—NEVER clutter the main monthly home screen with historical lists, templates, or fund ledgers. History opens an editable past-month workspace with a clear past-month banner (omitting *Toggle recurring template* so past edits never alter future templates). **Funds** manages global savings balances (`month_to_fund`, `fund_to_month`, `fund_to_fund`, `deposit`, `withdraw`) with optional target goals, no negative fund balances, and history-preserving deletion (requires `0` balance). **See expenses** opens a full day-grouped, latest-first feed of all expenses for a month with pocket filter chips and two-tap delete.

## Sync-Safe Vault Storage Schema
Store all user data as plain Markdown files inside the configurable root folder (default: `FinPlans`), normalized via `normalizePath()`. Never store all expenses in a single JSON file (causes mobile/desktop sync conflicts). YAML frontmatter is the source of truth, paired with a concise human-readable Markdown body.

```text
<rootFolder>/
├── recurring.md                  # YAML frontmatter: default_income, pockets: [{ id, name, amount }]
├── funds/
│   ├── funds.md                  # YAML frontmatter: funds: [{ id, name, target? }]
│   └── transactions/
│       └── YYYY-MM-DD-HHmmss-<4charId>.md   # YAML frontmatter: type, amount, from_fund_id/name, to_fund_id/name, month, note, created_at
└── YYYY-MM/
    ├── plan.md                   # YAML frontmatter: month, base_income, extra_incomes: [{ id, amount, note, created_at }], pockets: [{ id, name, amount, is_recurring }]
    └── expenses/
        └── YYYY-MM-DD-HHmmss-<4charId>.md   # YAML frontmatter: pocket_id, amount, category?, note, created_at
```

- All monetary calculations MUST be performed in integer minor units (`Math.round(value * 100)`) internally to prevent floating-point drift, and formatted with prefix currency symbol + South Asian digit grouping (`৳12,500`, `৳1,00,000`, `-৳250`; hide `.00` when whole, show 2 decimals when fractional).
- Never overwrite past `YYYY-MM` folders when editing `recurring.md` or the current month.
- Creating an expense writes a brand-new uniquely named `.md` file so offline edits on phone and Mac never collide.

## Obsidian API, Mobile & Review Compliance
These rules mirror `eslint-plugin-obsidianmd` and Obsidian's official Community Plugin review requirements:

- **Mobile-first (`isDesktopOnly: false`):** NEVER import Node.js or Electron modules (`fs`, `path`, `os`, `crypto`, `child_process`). Use `app.vault`, `app.fileManager`, and standard Web APIs exclusively.
- **No sample names:** Rename all boilerplate classes (`MyPlugin`, `SampleModal`, `SampleSettingTab`) to `FinPlans*` equivalents.
- **No view references on plugin class:** Do not store custom `ItemView` instances as properties on the main `Plugin` class (prevents memory leaks; use `workspace.getLeavesOfType()`).
- **Lifecycle safety:** Never call `detachLeavesOfType()` inside `onunload()`.
- **Safe DOM creation:** Use Obsidian DOM helpers (`createEl`, `createDiv`, `createSpan`, `setIcon`, `el.empty()`). NEVER use `innerHTML`, `outerHTML`, or `insertAdjacentHTML`.
- **Safe type narrowing:** Use `instanceof TFile` and `instanceof TFolder` instead of TypeScript `as TFile` / `as TFolder` casts.
- **Safe file deletion:** Always trash files via `app.fileManager.trashFile()`.
- **Styling:** Put all styling in `styles.css` using Obsidian CSS variables (`--background-primary`, `--background-secondary`, `--text-normal`, `--text-muted`, `--interactive-accent`, `--text-error`) and responsive touch targets (`>= 44px` height on mobile). Avoid inline styles.
- **Sentence case UI copy:** All labels, buttons, headings, and settings must use sentence case (e.g., `"Add expense"`, `"Change pocket size"`, `"Total remaining"`). Allowlist `"FinPlans"` in `eslint.config.mjs` under `obsidianmd/ui/sentence-case`.
- **Settings tab:** Use `new Setting(containerEl).setName(...).setHeading()` for headings; omit the word `"settings"` from headings. Provide settings for: Data folder (default `FinPlans`) and Currency symbol (default `৳`).
- **Commands:** No default hotkeys on commands; omit plugin ID/name from command IDs and titles.

## Code Architecture
Keep pure business logic decoupled from Obsidian APIs so it can be unit-tested in Vitest without mocking Obsidian:

- `src/types.ts` — Data models & settings types
- `src/logic/money.ts` — Integer minor-unit math & South Asian currency formatting
- `src/logic/budget.ts` — Pocket remainder, unallocated, total remaining, and month expense list calculations
- `src/logic/funds.ts` — Pure fund balance, month-transfer filtering, and deletion guard calculations
- `src/storage/markdown.ts` — Pure YAML frontmatter + readable Markdown body serialize/parse functions
- `src/storage/vaultStore.ts` — `app.vault` / `app.fileManager` CRUD layer
- `src/views/FinPlansView.ts` — Main `ItemView` (Home, Month Start setup, See expenses, Global Funds, Recurring manager, History browser & editable past month)
- `src/modals/` — Focused modals (`PocketActionModal`, `IncomeActionModal`, `PocketFormModal`, `PocketExpensesModal`, `FundActionModal`, `FundFormModal`, `FundHistoryModal`, `ChangeMonthModal`, `ConfirmDeleteModal`)
- `src/settings.ts` — `FinPlansSettingTab`
- `src/main.ts` — Thin plugin entrypoint

## Mandatory Verification & Progress Tracking
Before reporting any task or phase complete, run ALL four commands and fix every error and warning:

1. `npx tsc --noEmit`
2. `npm run lint`
3. `npm test`
4. `npm run build`

Update `PROGRESS.md` at the completion of every phase before committing.
