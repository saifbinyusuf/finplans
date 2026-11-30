# FinPlans

A minimalist, mobile-first monthly budgeting plugin for Obsidian using sync-safe plain Markdown storage.

## Features

- **Monthly zero-rollover budgets (`YYYY-MM`):** Start each calendar month fresh, pre-filled from recurring templates with room for one-off pockets.
- **Clear summary header:** Always track **Income** (tappable to add extra income or edit base income), **Unallocated**, and **Total remaining**.
- **Strict tap vs menu separation:**
  - Tap any pocket card to immediately **Add expense** (with `5k` → `5000` shorthand support) or switch with one tap to **Change pocket size**.
  - Tap the pocket's `⋮` menu for secondary actions: **Edit pocket name**, **Manage expenses**, **Make recurring** / **Remove from recurring**, and **Delete pocket**.
- **Dedicated sub-views:** Manage **Recurring templates** (for future months) and **History** (editable past months with a clear past-month banner) via header icons without cluttering the Home screen.
- **Zero-remaining focus:** Settled pockets with `0` remaining automatically fade and move to the bottom of the list (toggleable in settings).
- **Flexible display settings:** Configure currency symbol, prefix/suffix position, standard/South Asian/none comma grouping, decimal display, compact `k`/`M`/`B` cards mode, progress bars, and 12h/24h time format.

## Vault Storage Layout

Every expense is written to an independent Markdown file so concurrent offline edits on mobile and desktop never overwrite each other:

```text
FinPlans/
├── recurring.md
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
