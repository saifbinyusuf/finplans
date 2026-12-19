# FinPlans

A minimalist, mobile-first monthly budgeting plugin for Obsidian using sync-safe plain Markdown storage.

## Features

- **Monthly zero-rollover budgets (`YYYY-MM`):** Start any month fresh (current, upcoming, or past) with selectable Month + Year, duplicate protection, and editable month renaming or deletion from the month `⋮` menu.
- **Interactive summary header:** Track **Income** (tap to add extra income, move money to a fund, or change base income), **Unallocated** (tap to move unallocated income to a fund), and **Total remaining** (tap to open **See expenses**).
- **Strict tap vs menu separation:**
  - Tap any pocket card to immediately **Add expense** (with `5k` → `5000` shorthand support and a 1-tap `Use remaining` shortcut) or switch with one tap to **Change pocket size**.
  - Tap the pocket's `⋮` menu for secondary actions: **Edit pocket name**, **Manage expenses**, **Make recurring** / **Remove from recurring**, and **Delete pocket**.
- **See expenses sub-view:** View every expense in a month (latest first, grouped by local day) with a live summary bar, horizontally scrollable pocket filter chips, and two-tap delete (accessible from **Total remaining** or the month `⋮` menu).
- **Global Funds:** Create global savings/reserve funds with optional target goals, move money between **Month income ↔ Fund** and **Fund ↔ Fund**, or record direct **Deposits** and **Withdrawals** (accessible from the top-bar chest icon). Fund balances never go negative, and deleting a fund requires a `0` balance while preserving historical transfer notes.
- **Dedicated sub-views:** Manage **Recurring templates** (for future months) and **View months** (upcoming, current, and past months with outcomes) without cluttering the Home screen.
- **Zero-remaining focus:** Settled pockets with `0` remaining automatically fade and move to the bottom of the list (toggleable in settings).
- **Flexible display settings:** Configure currency symbol, prefix/suffix position, standard/South Asian/none comma grouping, decimal display, compact `k`/`M`/`B` cards mode, progress bars, and 12h/24h time format.

## Vault Storage Layout

Every expense is written to an independent Markdown file so concurrent offline edits on mobile and desktop never overwrite each other:

```text
FinPlans/
├── recurring.md
├── funds/
│   ├── funds.md
│   └── transactions/
│       └── YYYY-MM-DD-HHmmss-<4charId>.md
└── YYYY-MM/
    ├── plan.md
    └── expenses/
        └── YYYY-MM-DD-HHmmss-<4charId>.md
```

YAML frontmatter is the source of truth, paired with a concise human-readable Markdown body.

## Development

```bash
npm install
npx tsc --noEmit
npm run lint
npm test
npm run build
```
