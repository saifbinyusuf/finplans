# FinPlans — Development Progress

**Status:** Phase 3 complete (v1 ready for manual Obsidian testing)
**Current Target:** Manual verification in Obsidian Desktop & Mobile Emulation (`this.app.emulateMobile(true)`)

## Verification Commands
```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```

## Phase Checklist

### Phase 0 — Repo Scaffold, Agent Rules & Tooling
- [x] `manifest.json`, `versions.json`, `package.json`, `tsconfig.json`
- [x] `esbuild.config.mjs`, `vitest.config.ts`, `.gitignore`, `styles.css`
- [x] `AGENTS.md` & `PROGRESS.md`
- [x] `npm install` & `eslint.config.mjs` configured for `eslint-plugin-obsidianmd`
- [x] Phase 0 verification loop passed & committed

### Phase 1 — Pure Domain Logic & Markdown Codec (Vitest)
- [x] `src/types.ts`
- [x] `src/logic/money.ts`
- [x] `src/logic/budget.ts`
- [x] `src/storage/markdown.ts`
- [x] `tests/money.test.ts`, `tests/budget.test.ts`, `tests/markdown.test.ts`
- [x] Phase 1 verification loop passed & committed

### Phase 2 — Sync-Safe Vault Storage Layer
- [x] `src/storage/vaultStore.ts`
- [x] Phase 2 verification loop passed & committed

### Phase 3 — Mobile-First UI, Modals, Settings & Styling
- [x] `src/modals/PocketActionModal.ts`
- [x] `src/modals/IncomeActionModal.ts`
- [x] `src/modals/PocketFormModal.ts`
- [x] `src/modals/PocketExpensesModal.ts`
- [x] `src/modals/ConfirmDeleteModal.ts`
- [x] `src/views/FinPlansView.ts`
- [x] `src/settings.ts`
- [x] `src/main.ts`
- [x] `styles.css`
- [x] Phase 3 verification loop passed & committed

### Post-v1 Enhancements
- [x] Live `k`/`K` shorthand auto-conversion (`5k` -> `5000`) across all money inputs (`src/logic/money.ts`, `src/modals/moneyInput.ts`)
- [x] Month 3-dots (`⋮`) menu with `"Refresh template"` to load newly added recurring pockets into any month (`src/logic/budget.ts`, `src/storage/vaultStore.ts`, `src/views/FinPlansView.ts`)
- [x] Fade zero-remaining pockets (`.is-depleted`) and sort them to the bottom of the pocket list (`orderPocketSummaries` in `src/logic/budget.ts`, `src/views/FinPlansView.ts`, `styles.css`)
- [x] Expanded settings in `src/settings.ts` & `src/types.ts`: currency symbol position, number grouping (`standard` default, `south-asian`, `none`), decimal display (`auto`, `always`, `none`), compact `k`/`M` cards mode, toggleable empty-pocket fading/sorting, toggleable progress bars, and `12h`/`24h` time format
- [x] Final audit fixes & publishing prep (`LICENSE`, `README.md`, clean `manifest.json`, sync focus protection, `k`/`K` currency symbol boundary fix, compact `B` support)
- [x] `0.1.1` release prep: raised `minAppVersion` to `1.7.2` for `workspace.revealLeaf()`, set `authorUrl`, updated `versions.json`, and added `.github/workflows/release.yml` with GitHub build provenance attestation
- [x] `0.2.0` release: selectable/editable months (`ChangeMonthModal`, `renameMonth`, `deleteMonth`), duplicate-month guard, unified **View months** screen (`Upcoming`/`Current`/`Past`), mobile keyboard-safe modal/input positioning, floating `+` action bubbles (FAB), `Use remaining` quick-fill pill, and Enter flow (`PocketFormModal`)
- [x] `0.2.1` release: fixed mobile text overflow, Obsidian default `<button>` fixed-height/`nowrap` overrides, removed redundant calendar icon from Month top bar, and switched Month cards to ultra-minimal 2-row layout
- [x] `0.2.4` release: removed CSS `:has()` selectors for Obsidian CSS lint compliance, synced recurring status across non-past months when templates are deleted/toggled, and added `"Recurring templates"` to every month's `⋮` menu
- [x] `0.2.5` release (UI/UX polish, no new features): scroll-preserving re-render, accent pulse on updated pocket card, live "Remaining after / Over budget by" hint in Add expense, two-tap inline delete confirm, unified month header (🔁 📅 ⋮, single "Back to current month" chip), long-press/right-click pocket menu, parallel Months loading with delayed "Loading…", tappable default-income row (amount-only `PocketFormModal` mode), sticky setup footer (Unallocated + Start, hidden while mobile keyboard is open), muted recurring icon instead of pill, 3-across phone summary with short "Remaining" label, date-grouped Manage expenses, and modal drafts kept across tab switches
- [x] `0.3.0` release: **See expenses** full sub-view (latest-first, day-grouped, live summary bar, horizontal pocket filter chips, two-tap delete; reachable from **Total remaining** card and month `⋮` menu), global **Funds** (`funds/funds.md` + `funds/transactions/*.md`, `Month income ↔ Fund`, `Fund ↔ Fund`, direct `Deposit` / `Withdraw`, optional target goals with progress bars, strict non-negative fund guardrails, history-preserving `0`-balance delete, symmetric monthly Income math, 3-tab `IncomeActionModal` with unified activity list, interactive 3-card summary header, custom chest icon `finplans-chest`), `Remaining` label CSS cascade fix, and selectable expense category pills (`Groceries`, `Eat-outs`, `Transport`, `Medical`, `Sadaqah`, `Others`, default `Others`) stored in expense frontmatter/body with badges in **See expenses** and **Manage expenses**.
- [x] `0.4.0` release (Visual redesign — Docked Bar + Quick Log): matched `option_3_docked_bar_quick_log.html` across all views and modals using Obsidian CSS variables and `color-mix(in oklab, ...)` light/dark tints — added persistent 5-tab docked bottom bar (**Budget**, **Funds**, **Recurring**, **History**, **Settings**), in-view Settings screen synced with `FinPlansSettingTab` via shared `applyFinPlansSetting`, chronological `‹ Month Year ›` stepper (`getAdjacentMonthKeys`), Filter pill menu (`filterPocketSummaries`), full-width Remaining hero card (`computeSpendProgress`) with `Breakdown` pill opening **See expenses**, 2-column Income/Unallocated row (`tabular-nums`), action-forward quick-log `+` / transfer buttons on pocket and fund cards, `⋮` options buttons inside `PocketActionModal` and `FundActionModal`, and moved month actions into Obsidian's native `onPaneMenu()`.
- [x] `0.4.3` release (Mobile keyboard & Android Settings fix): added pure keyboard metrics/scroll helpers (`src/logic/keyboard.ts`, `tests/keyboard.test.ts`), shared `watchKeyboard` tracker wired into `FinPlansView` and all 5 input modals, `overflow: clip` + `flex: 1 1 auto; min-height: 0` container lock fixing the Settings page shift, `enterkeyhint="done"` on Settings text inputs, unmeasured Android (`adjustPan`) tuning keeping bottom chrome mounted so it returns immediately on keyboard dismiss without jumping, calm top-anchored mobile input modals (`.finplans-modal-input`) with centered non-input modals, and `prefers-reduced-motion` support.
- [x] `0.5.4` release (Input modal mobile ergonomics & smart default category): pinned submit footers outside scrolling `.finplans-modal-body` across all 5 input modals (`createPinnedModalFooter`, `nextModalFormId`), horizontal single-row scrollable category strip on mobile with auto-scroll to active pill, collapsed empty `.finplans-hint:empty`/`.finplans-form-error:empty` rows, compact inline `.finplans-modal-meta`, `>= 16px` mobile input/select font size preventing iOS zoom, `overscroll-behavior: contain` on modal scrollers, and `getDefaultPocketCategory` pre-selecting pocket-name or most recent expense category in `PocketActionModal`.
- [x] `0.7.0` release (Drag reordering, expense editing, inline math, budget moves & searchable Breakdown): pointer-based drag-to-reorder across monthly pockets (active-among-active & depleted-among-depleted; Expense map pinned outside list), Recurring templates, and Funds; mobile secondary actions moved strictly to modal `⋮` menus; edit/move existing expenses (`ExpenseEditModal`, preserving file path and `createdAt`) from both Manage expenses and See expenses; inline `+`/`-` math with `k`/`K` shorthand, live `= <amount>` preview, `=` collapse, and focus-safe `+`/`−` buttons (`attachMoneyMathInput`); `Move budget` pocket menu action (`MoveBudgetModal`, Unallocated invariant); searchable, category-filterable See expenses feed and actionable Expense map `View expenses` drill-down.
- [x] `0.7.1` release (Android touch drag fix & review-bot warning cleanup): switched touch drag in `src/views/dragReorder.ts` to pre-registered Touch Events (`touchstart` + upfront non-passive `touchmove` on `.finplans-pocket-list`, `TOUCH_MOVE_CANCEL_PX = 8`, synchronous `preventDefault()` + `stopPropagation()` during drag, no late `setPointerCapture` on touch) while keeping Pointer Events for desktop mouse/pen, plus `.finplans-is-dragging` `touch-action: none` / `overscroll-behavior: contain` / `user-select: none` guards; removed `globalThis` type cast in `FinPlansView.ts` and replaced `display: contents` in `styles.css`.
- [x] `0.7.2` release (Mobile input modal keyboard UX): moved mobile input-modal metadata into compact header subtitles (`setModalHeaderSubtitle`) with top-left `44×44` `⋮` actions (`attachModalHeaderMoreButton`), hid redundant `.finplans-modal-meta` cards on mobile input modals only, tightened header/tab/footer/gap spacing, added `52dvh` unmeasured Android fallback height cap + `24px` bottom scroll runway, upgraded `waitForKeyboardSettle` with a `450ms` decimal→QWERTY re-settle window, kept `attachKeyboardSafeFocus` cleanup intact across multi-fire resizes, and added `enterkeyhint="next"`/`"done"` plus `!evt.isComposing` Enter guards across all 7 input modals.

---

## Verification & Session Log

### 2026-11-30 — Phase 0 Complete
- Scaffolded repository (`package.json`, `manifest.json`, `versions.json`, `tsconfig.json`, `esbuild.config.mjs`, `vitest.config.ts`, `eslint.config.mjs`, `AGENTS.md`, `PROGRESS.md`).
- Configured `eslint-plugin-obsidianmd` (`0.6.0`) flat config with `"FinPlans"` allowlisted under `obsidianmd/ui/sentence-case`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (1/1 smoke test passed), `npm run build` (`main.js` built cleanly).

### 2026-11-30 — Phase 1 Complete
- Implemented `src/types.ts`, `src/logic/money.ts` (minor-unit math + South Asian digit grouping), `src/logic/budget.ts` (summary calculations + helpers), and `src/storage/markdown.ts` (YAML frontmatter + readable Markdown body codec).
- Added 18 Vitest tests across `tests/money.test.ts`, `tests/budget.test.ts`, and `tests/markdown.test.ts`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (18/18 passed), `npm run build` (`main.js` built cleanly).

### 2026-11-30 — Phase 2 Complete
- Implemented `src/storage/vaultStore.ts` using `app.vault`, `app.fileManager.trashFile()`, `normalizePath()`, and `instanceof TFile`/`TFolder`.
- Raised `minAppVersion` in `manifest.json` and `versions.json` to `1.6.6` per `obsidianmd/no-unsupported-api` for `FileManager.trashFile`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (18/18 passed), `npm run build` (`main.js` built cleanly).

### 2026-11-30 — Phase 3 Complete
- Built all 5 focused modals (`PocketActionModal`, `IncomeActionModal`, `PocketFormModal`, `PocketExpensesModal`, `ConfirmDeleteModal`).
- Built `FinPlansView` (Start-of-month setup, Monthly Home workspace, Recurring templates sub-view, History list & editable past-month sub-view).
- Built `FinPlansSettingTab` with both declarative Obsidian 1.13+ `getSettingDefinitions()` and `< 1.13.0` `display()` fallback, plus `FinPlansPlugin` entrypoint with debounced vault sync watchers.
- Styled all views and modals in `styles.css` with Obsidian CSS variables and `>= 44px` mobile touch targets.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (18/18 passed across 3 test files), `npm run build` (`main.js` built cleanly).

### 2026-11-30 — Shorthand Input & Refresh Template
- Added `k`/`K` shorthand parsing and live auto-conversion (`5k` -> `5000`, `5.5k` -> `5500`) across all monetary inputs via `expandMoneyShorthand` and `attachMoneyShorthand`.
- Added a month-level `⋮` menu (`Month options`) with `Refresh template` on Home, Start-of-month setup, and editable Past-month views to append missing recurring templates without altering existing pockets, income, or expenses.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (22/22 passed across 3 test files), `npm run build` (`main.js` built cleanly).

### 2026-11-30 — Zero-Remaining Pocket Fading & Ordering
- Added `orderPocketSummaries` in `src/logic/budget.ts` so active and overspent pockets (`remaining !== 0`) stay at the top and zero-remaining pockets (`remaining === 0`) sort cleanly to the bottom in stable order.
- Added `.finplans-pocket-card.is-depleted` styling in `styles.css` (`opacity: 0.55`, `0.85` on hover/focus) and applied it in `src/views/FinPlansView.ts`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (23/23 passed across 3 test files), `npm run build` (`main.js` built cleanly).

### 2026-11-30 — Expanded Display & Interface Settings
- Added 7 new settings across 3 groups (`Storage`, `Currency and numbers`, `Interface`) in `src/settings.ts` (both Obsidian 1.13+ declarative `getSettingDefinitions()` and `< 1.13.0` `display()` fallback) and `src/main.ts` (`loadSettings()`).
- Updated `src/logic/money.ts`, `src/logic/budget.ts`, `src/storage/markdown.ts`, `src/storage/vaultStore.ts`, `src/modals/*`, and `src/views/FinPlansView.ts` to support standard (default), South Asian, and ungrouped commas; prefix/suffix currency placement; auto/always/whole decimals; compact `k`/`M` cards mode (keeping exact numbers in modals, Manage expenses, and Markdown files); toggleable fading/sorting for empty pockets; toggleable progress bars; and 12-hour (default) vs 24-hour timestamps.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (24/24 passed across 3 test files), `npm run build` (`main.js` built cleanly).

### 2026-11-30 — Final Audit & Publishing Readiness
- Fixed `parseMoneyInput` boundary stripping so single-letter `"K"` currency symbols do not strip the `k`/`K` shorthand suffix.
- Added `B` (billions) support to `formatCompactMagnitude` for amounts >= 1B or rounding up from 999.99M.
- Hardened `FinPlansView.refresh()` and `renderMonthSetup()` against external vault-sync refreshes interrupting focused inputs, wiping an active Start-of-month draft, or keeping stale drafts after changing the Data folder setting.
- Added `LICENSE` (MIT), `README.md`, and removed empty `authorUrl` from `manifest.json` so `obsidianmd/validate-license` and `obsidianmd/validate-manifest` pass cleanly.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (24/24 passed across 3 test files), `npm run build` (`main.js` built cleanly).

### 2026-11-30 — `0.1.1` Release & Provenance Workflow
- Raised `minAppVersion` to `1.7.2` in `manifest.json` and `versions.json` because `workspace.revealLeaf()` in `src/main.ts` requires Obsidian `1.7.2+`.
- Set `authorUrl` (`https://github.com/saifbinyusuf`) and bumped plugin version to `0.1.1` in `manifest.json` and `package.json`.
- Added `.github/workflows/release.yml` using `actions/attest-build-provenance@v2` and `softprops/action-gh-release@v2` to automatically verify, attest, and publish `main.js`, `manifest.json`, and `styles.css` on semver tag pushes.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (24/24 passed across 3 test files), `npm run build` (`main.js` built cleanly).

### 2026-11-30 — `0.2.0` Month Planning, View Months & Mobile Polish
- Added selectable Month + Year picker to month setup (`renderMonthSetup`) with live duplicate-month guard and 1-tap `Open <Month>` navigation (`createMonthPlan`, `getDefaultNewMonthKey`, `buildMonthKey`, `parseMonthKey`, `getNextMonthKey`, `classifyMonth`).
- Added `Change month` (`ChangeMonthModal` + `VaultStore.renameMonth`) and `Delete month` (`VaultStore.deleteMonth` via `app.fileManager.trashFile`) to every month's `⋮` menu.
- Replaced History with unified **View months** screen (`renderMonthsListView`, accessible via calendar icon or tappable month title) showing `Upcoming`/`Current`/`Past` badges, full outcomes, and a FAB to plan a new month.
- Replaced bottom full-width buttons with pane-scoped floating `+` bubbles (FAB) lifted above Obsidian's mobile bottom bar, added top-anchored scrollable mobile modals + `attachKeyboardSafeFocus`, added `Use remaining` quick-fill pill in `PocketActionModal`, and added `Enter` focus advance in `PocketFormModal`.
- Bumped version to `0.2.0` across `manifest.json`, `package.json`, and `versions.json`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (25/25 passed across 3 test files), `npm run build` (`main.js` built cleanly).

### 2026-11-30 — `0.2.1` Mobile Text Overflow & Button Wrapping Fixes
- Removed redundant calendar icon from the Month workspace top bar (`FinPlansView.ts`) since tapping `<Month Year> ▾` opens View months, freeing horizontal space for long month names.
- Replaced the month title dropdown button with a clean `<h2>` heading paired with a leading calendar icon (`.finplans-month-heading`), restored the `calendar` ("View months") icon on the current month's top bar, and lifted the mobile `.finplans-fab` to `96px` so it clears Obsidian's floating mobile bottom bar cleanly.
- Updated Month cards in `renderMonthsListView` to the ultra-minimal 2-row layout (`Month + badge | Remaining` on top row, `Spent X of Y` below).
- Fixed Obsidian's default `<button>` fixed height and `white-space: nowrap` rules across `styles.css` (`.finplans-month-title-btn`, `.finplans-summary-card`, `.finplans-history-card`, `.finplans-template-row`, `.finplans-segmented-btn`, `.finplans-quick-fill-btn`, `.finplans-chip-btn`, `.finplans-btn-*`) and added `min-width: 0` + `overflow-wrap: anywhere` / `break-word` across flex/grid children.
- Bumped version to `0.2.1` across `manifest.json`, `package.json`, and `versions.json`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (25/25 passed across 3 test files), `npm run build` (`main.js` built cleanly).

### 2026-11-30 — `0.2.4` CSS Lint Fix & Recurring Sync
- Removed `:has()` CSS selectors in `styles.css` by adding `finplans-modal-container` directly to `this.containerEl` in all 6 modals (`ChangeMonthModal`, `ConfirmDeleteModal`, `IncomeActionModal`, `PocketActionModal`, `PocketExpensesModal`, `PocketFormModal`) for Obsidian CSS lint compliance.
- Synced recurring pocket badges (`isRecurring`) across current/upcoming months and month setup when recurring templates are deleted or toggled (`syncPlanRecurringFlags`, `VaultStore.syncNonPastMonthsRecurringFlags`), and added `"Recurring templates"` to every month's `⋮` menu with back-navigation to the originating month.
- Bumped version to `0.2.4` across `manifest.json`, `package.json`, and `versions.json`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (27/27 passed across 3 test files), `npm run build` (`main.js` built cleanly).

### 2026-12-19 — `0.3.0` See Expenses, Global Funds, Chest Icon & Expense Categories
- Added full **See expenses** sub-view and global **Funds** (`src/logic/funds.ts`, `funds/funds.md`, `funds/transactions/*.md`, `FundFormModal`, `FundActionModal`, `FundHistoryModal`, 3-tab `IncomeActionModal` with unified activity list, symmetric monthly Income math, and interactive 3-card summary header).
- Registered custom Lucide-style chest icon (`src/icons.ts`, `finplans-chest`) replacing `piggy-bank` and fixed the CSS cascade bug hiding `.label-short` ("Remaining") on narrow viewports.
- Added selectable expense category pills (`Groceries`, `Eat-outs`, `Transport`, `Medical`, `Sadaqah`, `Others`, defaulting to `Others`) persisted as optional `category` in expense notes with badges in **See expenses** and **Manage expenses**.
- Bumped version to `0.3.0` across `manifest.json`, `package.json`, and `versions.json`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (45/45 passed across 5 test files), `npm run build` (`main.js` built cleanly).

### 2026-12-19 — `0.4.0` Visual Redesign (Docked Bar + Quick Log)
- Added pure helpers `filterPocketSummaries`, `getAdjacentMonthKeys`, and `computeSpendProgress` in `src/logic/budget.ts` with unit tests in `tests/budget.test.ts`.
- Extracted `applyFinPlansSetting` and option maps in `src/settings.ts`, added `FinPlansPlugin.updateSetting` in `src/main.ts`, and built an in-view card-based Settings tab synced with Obsidian's plugin settings tab.
- Added optional `onOpenOptions` (`⋮`) buttons to `PocketActionModal` and `FundActionModal` and unified `.finplans-modal-meta-info` headers across action/history modals.
- Redesigned `src/views/FinPlansView.ts` with a persistent 5-tab docked bottom navigation bar (**Budget**, **Funds**, **Recurring**, **History**, **Settings**), `‹ Month Year ›` stepper, pocket **Filter** menu, hero **Remaining to spend** card (tappable for **See expenses**), 2-column **Income** / **Unallocated** row, quick-log `+` / quick-manage buttons on pocket and fund cards, and native view-header `onPaneMenu()` month options.
- Rewrote `styles.css` scoped to `.finplans-container` / `.finplans-modal` with Obsidian CSS variables, `color-mix(in oklab, ...)` light/dark tints, native `<progress>` styling, accessible pill switches, `:focus-visible` outlines, reduced-motion handling, and Forced Colors Mode borders (zero CDN assets, zero `:has()`).
- Bumped version to `0.4.0` across `manifest.json`, `package.json`, and `versions.json`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (50/50 passed across 5 test files), `npm run build` (`main.js` built cleanly).

### 2026-12-19 — Mobile polish (navbar, larger amounts, bottom-sheet modals)
- Hid Obsidian's mobile bottom toolbar while a FinPlans view is active; enlarged Income/Unallocated (+50%) and pocket (+70%) amounts.
- Mobile modals are now bottom sheets that lift above the keyboard via `src/modals/keyboardLayout.ts` (`--finplans-kb`, `--finplans-vvh`, `is-keyboard-open`), with a short slide-up/padding transition and reduced-motion support.
- Verification: `npx tsc --noEmit`, `npm run lint`, `npm test` (50/50), `npm run build` all clean.
- Follow-up: reverted bottom-sheet modals (hid the input behind the keyboard on device); modals again float to the top while a field is focused and re-centre only once the keyboard is observed closing or focus leaves. Pocket amount size set to 90% of the hero value (25.2px).
- Bottom nav: removed the extra `safe-area-inset-bottom` padding so the bottom gap matches the top gap (6px).

### 2026-12-19 — `0.4.3` Shared Mobile Keyboard Tracker & Android Settings Fix
- Added pure keyboard metrics, orientation-reset, and container-scoped scroll helpers in `src/logic/keyboard.ts` with 18 unit tests in `tests/keyboard.test.ts`.
- Rewrote `src/modals/keyboardLayout.ts` as the shared `watchKeyboard` tracker wired into `FinPlansView` and all 5 input modals (`PocketActionModal`, `IncomeActionModal`, `FundActionModal`, `PocketFormModal`, `FundFormModal`) with explicit `onClose` cleanup, ignoring non-text `<input>` switches, resetting baseline on orientation change, waiting if `onOpen()` runs pre-mount, and guarding `isOpen` on `hasTextFocus`.
- Fixed the Android Settings page shift via `overflow: clip` + `flex: 1 1 auto; min-height: 0` on `.finplans-container` / `.view-content.finplans-container` (overriding Obsidian's `.view-content` overflow) and added `enterkeyhint="done"` on Settings text inputs.
- Tuned unmeasured Android (`adjustPan`) behavior based on Galaxy S24 testing: kept bottom nav, setup sticky footer, and FAB mounted when viewport shrinkage is not reported (so they return immediately on Samsung keyboard dismiss with no ~124 px layout jump), avoided double-scrolling bottom fields in `src/modals/moneyInput.ts`, anchored mobile input modals (`.finplans-modal-input`) calmly near the top while keeping non-input modals centered, and ensured `.finplans-modal` disables transitions under `prefers-reduced-motion`.
- Bumped version to `0.4.3` across `manifest.json`, `package.json`, and `versions.json`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (68/68 passed across 6 test files), `npm run build` (`main.js` built cleanly).

### 2026-12-19 — `0.5.0` Expense Map Treemap, Custom Categories & Note Matching
- Added pure squarified treemap layout in `src/logic/treemap.ts` (`buildExpenseTreemap`): tile area = share of monthly spending, buckets under 4% (or beyond 7 tiles) merge into **Other**, rectangles returned as percentages of the box. Added `otherId` support so **Categories** mode merges `Others` with tiny/overflow buckets into a single `Others` tile.
- `FinPlansView.renderExpenseMap` renders an **Expense map** card directly below the pocket cards on the month workspace (Home, upcoming, and past months; hidden when nothing is spent) with a header **Categories / Pockets** segmented pill toggle persisted via `expenseMapView` (default `"categories"`, skipping self-leaf re-render via `excludeLeaf`). Labels and percent/amount sit inside each tile with size-based density, `.is-wide` layout for shallow wide small tiles, and theme-adaptive Obsidian CSS variables with forced-colors borders.
- Added pure category management and resolution helpers in `src/logic/categories.ts` (`normalizeExpenseCategories`, `slugifyCategoryId` with Unicode combining-mark support, `findCategoryByNote`, `resolveExpenseCategory`, `addExpenseCategory`, `deleteExpenseCategory`, `areDefaultExpenseCategories`, `aggregateExpensesByCategory`); re-exported `isExpenseCategory` and `getExpenseCategoryLabel` from `src/logic/budget.ts`.
- Stored `expenseCategories` and `expenseMapView` in plugin settings (`src/types.ts`, `src/main.ts`, `src/settings.ts`). Updated `src/storage/markdown.ts` and `src/storage/vaultStore.ts` to preserve custom category IDs in expense frontmatter without rewriting existing files.
- Dynamic resolution applies everywhere (**Expense map**, **See expenses**, and **Manage expenses**): active explicit non-`others` category wins, otherwise exact case-insensitive note match against active categories, else `Others`. Deleting a category leaves expense files untouched and falls back dynamically to `Others`.
- Added **Add**, two-tap **Delete** (all except `Others`), and **Reset defaults** in both FinPlans' in-view Settings tab (`FinPlansView.renderSettingsView`) and Obsidian's plugin settings tab (`FinPlansSettingTab` definitions + fallback `display()`, with `requireApiVersion("1.13.0")` guard on `update()`).
- Updated `PocketActionModal` to render active categories and live-highlight matching pills while typing in the Note field until the user manually picks a pill.
- Bumped version to `0.5.0` across `manifest.json`, `package.json`, and `versions.json`.
- Tests: added `tests/treemap.test.ts` (12 tests) and `tests/categories.test.ts` (11 tests), and updated `tests/markdown.test.ts` for custom category IDs. Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (91/91 passed across 8 test files), `npm run build` (`main.js` built cleanly).

### 2026-12-19 — `0.5.1` Adversarial Audit Fixes (Expense Map & Custom Categories)
- **Treemap layout & rounding (`src/logic/treemap.ts`, `styles.css`, `src/views/FinPlansView.ts`):** Switched to dimension-aware tile sizing (`classifyTileLayout` with worst-case 360px phone dimensions) returning `wide` and `mergedNames`; prevented named categories from collapsing into `Others 100%` when untagged spending dominates; prevented `100%` next to `<1%` in `formatSharePercent`; rendered tiles as tappable `<button>` elements with an inline detail readout (including absorbed `mergedNames`) for mobile/keyboard inspection of `xs` and merged tiles; used compact amounts on `md` tiles and synced the header total with `result.total`.
- **Category resolution & storage safety (`src/logic/categories.ts`):** Applied Unicode NFC normalization across deduplication, matching, and lookups; added deterministic 32-bit FNV-1a hash suffixes for lossy slugs (so `"A & B"` vs `"A / B"`, `"C++"` vs `"C"`, `"!!!"` vs `"???"` never collide or hijack deleted expenses on re-add); added `MAX_CATEGORY_LABEL_LENGTH = 40`; netted negative refund entries inside `aggregateExpensesByCategory` before filtering `value > 0`.
- **Modal feedback (`src/modals/PocketActionModal.ts`):** Added a live inline hint when the user picks `Others` while the note exactly matches another active category so note-override behavior is explicit instead of silent.
- **Settings reliability & sync (`src/settings.ts`, `src/main.ts`, `src/views/FinPlansView.ts`):** Added `FinPlansSettingTab.refreshDefinitions()` wired from `updateSetting("expenseCategories", ...)` so Obsidian 1.13+ Settings search stays synced; guarded Enter with `!evt.isComposing`, cleared input immediately on submit, added in-flight guards and error notices (no unhandled rejections); updated in-view Settings to re-render only the category list via `excludeLeaf` (eliminating the focus/save race and armed-delete wipes); hoisted `normalizeExpenseCategories` out of the `renderExpensesView` row loop; capped `.finplans-category-pills` height with scroll.
- **Responsive layout, contrast & forced-colors (`styles.css`):** Allowed `.finplans-expense-map-header` wrapping and meta truncation on narrow phones; enforced `>= 44px` touch targets on mobile toggle and delete controls; fixed `is-wide` flex truncation; added a 6th distinct tone (`tone-5`, eliminating `rank % 5` wraparound) and improved `tone-1` / `tone-2` WCAG AA contrast in light and dark themes; raised forced-colors specificity for `button.finplans-treemap-tile`.
- Bumped version to `0.5.1` across `manifest.json`, `package.json`, and `versions.json`.
- Tests: expanded `tests/categories.test.ts` (14 tests) and `tests/treemap.test.ts` (13 tests). Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (95/95 passed across 8 test files), `npm run build` (`main.js` built cleanly).

### 2026-12-19 — `0.5.2` Visibility-First Treemap Floor, Tone Specificity Fix & Itemized Breakdown
- **Horizontal-first layout & visual floor (`src/logic/treemap.ts`):** Switched default layout to `70 × 100` horizontal-first slicing (`cw > ch`), added `computeVisualShares` water-filling floor (`18%` for 2-tile splits, `min(0.10, 0.52 / n)` for `n >= 3`; pass `minVisualShare: 0` for exact area proportions), kept real percentages/amounts on labels, and lowered `minShare` to `0.03` with strict `< 3%` merging in both Categories and Pockets (removing the `kept.length === 0` promotion).
- **Itemized `Others`/`Other` breakdown (`src/logic/treemap.ts`, `src/views/FinPlansView.ts`, `styles.css`):** Recorded `directOtherValue` and `mergedItems` on `TreemapTile` and updated the tapped detail readout to show absorbed `< 3%` items with exact amounts (e.g. `Uncategorized ৳89,500 · Medical ৳1,000 · Transport ৳800`).
- **Fixed monotone CSS specificity bug & mobile header (`styles.css`):** Scoped every `.tone-*` rule to `.finplans-container button.finplans-treemap-tile.tone-*` so all 7 tones (accent, soft accent, amber, coral tint, green tint, purple/indigo tint, neutral grey `Others`) render distinctly in light and dark themes; kept the `Categories | Pockets` toggle compact on one header row on normal mobile widths (wrapping only below `320px`).
- **Label-match hardening (`src/logic/categories.ts`):** Matched `explicitId` against category display labels as well as IDs in `resolveExpenseCategory`.
- Bumped version to `0.5.2` across `manifest.json`, `package.json`, and `versions.json`.
- Tests: rewrote `tests/treemap.test.ts` (16 tests) and extended `tests/categories.test.ts` (14 tests). Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (98/98 passed across 8 test files), `npm run build` (`main.js` built cleanly).

### 2026-12-19 — `0.5.3` CSS & Obsidian Review Lint Fixes
- Removed `!important` under `@media (prefers-reduced-motion: reduce)` in `styles.css` by overriding `--finplans-transition: 0.01ms linear;` on `.finplans-container, .finplans-modal`.
- Replaced `:has(.workspace-leaf.mod-active .finplans-container)` in `styles.css` with a `finplans-active-view` body class synced via `active-leaf-change`, `layout-change`, and `onLayoutReady` in `src/main.ts` (using `this.app.workspace.containerEl.doc.body` for `obsidianmd/prefer-active-doc`, cleaned up on `onunload()`).
- Extracted `renderFallbackSettings()` in `src/settings.ts` so fallback category controls re-render without directly calling deprecated `this.display()`.
- Bumped version to `0.5.3` across `manifest.json`, `package.json`, and `versions.json`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (98/98 passed across 8 test files), `npm run build` (`main.js` built cleanly), zero `!important` or `:has(` in `styles.css`.

### 2026-12-24 — `0.5.4` Input Modal Mobile Ergonomics & Smart Default Category
- Added `nextModalFormId` and `createPinnedModalFooter` in `src/modals/keyboardLayout.ts` and updated all 5 input modals (`PocketActionModal`, `IncomeActionModal`, `FundActionModal`, `PocketFormModal`, `FundFormModal`) to render a scrollable `.finplans-modal-body` with a pinned `.finplans-modal-footer` (`form="<id>"`) and updated `attachKeyboardSafeFocus` in `src/modals/moneyInput.ts` to target `.finplans-modal-body`.
- Updated `styles.css` with single-row horizontally scrollable `.finplans-category-pills` on mobile/narrow viewports (auto-scrolled to the active pill in `PocketActionModal`), collapsed `.finplans-hint:empty`/`.finplans-form-error:empty` rows, compact inline `.finplans-modal-meta-info`, `max(1rem, 16px)` mobile input/select typography to prevent iOS auto-zoom, and `overscroll-behavior: contain` on modal scrollers.
- Added pure `getDefaultPocketCategory` in `src/logic/categories.ts` with 3 unit test groups in `tests/categories.test.ts` and wired it into `PocketActionModal` so pocket-name matches or the latest expense category pre-select automatically while preserving live note-match override.
- Bumped version to `0.5.4` across `manifest.json`, `package.json`, and `versions.json`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (101/101 passed across 8 test files), `npm run build` (`main.js` built cleanly).

### 2026-12-24 — `0.5.5` Mobile Modal Padding Balance & CSS Lint Fix
- Tightened mobile `.finplans-modal` header spacing (`padding: 14px 52px 4px`, close button at `top: 6px`, `.modal-content` `padding-top: 8px`) and restored bottom breathing room below pinned submit buttons (`padding: 10px 0 14px` on `.finplans-modal-footer`), reducing total modal height while balancing top and bottom margins.
- Replaced `column-gap: 8px; row-gap: 2px;` on `.finplans-modal-meta-info` with `gap: 2px 8px;` to eliminate Obsidian's CSS lint `"multicolumn"` warning.
- Bumped version to `0.5.5` across `manifest.json`, `package.json`, and `versions.json`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (101/101 passed across 8 test files), `npm run build` (`main.js` built cleanly).

### 2026-12-24 — `0.5.6` Mobile Modal Title Centering & Income Activity Scroll Fix
- Centered `.modal-header` / `.modal-title` explicitly both horizontally (`width: 100%; text-align: center;` with symmetric `56px` inline padding) and vertically (`min-height: 56px; padding: 6px 56px;` aligned with the `top: 6px` close button, `padding-top: 0` on `.modal-content`).
- Removed nested scrolling on `.finplans-modal-body .finplans-entry-list` (`max-height: none; overflow: visible;`) and dropped `overscroll-behavior: contain` from `.finplans-entry-list` so dragging anywhere on the **Income activity** list smoothly scrolls the modal body up and down.
- Bumped version to `0.5.6` across `manifest.json`, `package.json`, and `versions.json`.
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (101/101 passed across 8 test files), `npm run build` (`main.js` built cleanly).

### 2026-12-25 — `0.5.7` Obsidian 1.16 Mobile & Native Interface Compatibility
- Added `icon: "wallet"` to `finplans:open-budget` in `src/main.ts` so the command displays the wallet icon in Obsidian 1.16 mobile **Settings → Interface → Navigation** and toolbars.
- Scoped `.mobile-navbar` hiding in `styles.css` to `body.is-mobile:not(.has-native-chrome).finplans-active-view` so turning **Native interface** off preserves legacy behavior unchanged, and added Option A top-docked compact 5-tab bar + `--safe-area-inset-*` bottom/FAB/footer/modal spacing strictly under `body.is-mobile.has-native-chrome`.
- Replaced global `window` viewport/media/RAF lookups with `el.win` in `src/modals/keyboardLayout.ts`, `src/modals/moneyInput.ts`, and `src/modals/PocketActionModal.ts` (keeping `window.setTimeout` / `window.clearTimeout`).
- Added cross-window safe DOM type guards in `src/dom.ts` replacing deprecated `Node.prototype.instanceOf()` calls (keeping `minAppVersion: "1.7.2"`).
- Updated `obsidian` to `1.16.0` (`eslint-plugin-obsidianmd` at `0.6.0`), set up live workspace skills (`.agents/skills/obsidian-live-docs/SKILL.md`, `.agents/skills/finplans-live-test/SKILL.md`), and verified all 4 checks (`npx tsc --noEmit`, `npm run lint`, `npm test`, `npm run build`) plus live `ObsidianDevVault` desktop, legacy mobile, and simulated `has-native-chrome` screenshots.
- Bumped version to `0.5.7` across `manifest.json`, `package.json`, `package-lock.json`, and `versions.json`.

### 2026-12-25 — `0.5.8` Native-Chrome Inline Add Actions & Lint-Clean DOM Guards
- Replaced `instanceof win.<Ctor>` in `src/dom.ts` with W3C DOM property checks (`nodeType === 1`, `namespaceURI === "http://www.w3.org/1999/xhtml"`, `tagName`) so both local ESLint and the Obsidian review bot report 0 warnings.
- Replaced the floating `+` FAB with inline `Add pocket` / `Add fund` / `Plan month` accent buttons strictly under `body.is-mobile.has-native-chrome` (hiding `.finplans-fab` only when Native interface is ON so it never collides with Obsidian 1.16's native quick-note `+`, while leaving desktop and Native interface OFF unchanged).
- Bumped version to `0.5.8` across `manifest.json`, `package.json`, `package-lock.json`, and `versions.json`, and verified all 4 checks plus live `ObsidianDevVault` screenshots.

### 2026-12-26 — `0.6.0` Desktop-Optimized Workspace
- Added optional `refWidth`/`refHeight` options to `buildExpenseTreemap` (`src/logic/treemap.ts`) with unit tests in `tests/treemap.test.ts` (preserving all portrait mobile defaults).
- Scoped desktop enhancements strictly to `body:not(.is-mobile)` (CSS) and `!Platform.isMobile && !el.doc.body.hasClass("is-mobile")` (TS) using CSS Container Queries (`finplans` and `pockets` containers) so mobile (legacy and `has-native-chrome`) stays untouched while narrow split panes stay compact.
- Implemented top DOM-ordered horizontal nav bar, inline header action buttons (hiding the desktop FAB), 3-card summary strip (`780px+`), 2-column grids for Funds/History/Recurring and Pockets (`480px+` pockets column, `3` columns at `800px+`), two-column Budget body with sticky container-aware `ResizeObserver` Expense map (`860px+`) and hover detail preview, hover-revealed `⋮` options buttons on Pocket/Fund cards, tabular See expenses rows, Obsidian-native inline Settings rows, calibrated desktop typography/density, and snug `440px`/`520px` desktop modals (`finplans-modal-wide` on `IncomeActionModal`, `PocketExpensesModal`, `FundHistoryModal`).
- Verification: `npx tsc --noEmit` (0 errors), `npm run lint` (0 warnings/errors), `npm test` (102/102 passed across 8 test files), `npm run build` (`main.js` built cleanly), CSS scan clean (zero `!important`, `:has(`, `column-gap`/`row-gap`).
- Live screenshot polish (`ObsidianDevVault`, Obsidian 1.16.2): moved the 3-card desktop summary strip threshold from `620px` to `780px` (`minmax(310px, 1.5fr)`) and set `overflow-wrap: break-word` on desktop `.finplans-hero-value` / `.finplans-pocket-remaining` to prevent mid-number wrapping at `680px`; hid `.finplans-desktop-add-btn` explicitly under `body.is-mobile.has-native-chrome` to prevent duplicate `Add pocket` buttons on mobile native mode; kept horizontal-first `70 × 100` treemap slicing on desktop (passing only `refWidth`/`refHeight` for tile density); verified desktop (wide `980px`, medium `680px`, `PocketActionModal`, See expenses, Settings) and mobile regression checks (legacy WebView & simulated `has-native-chrome`) with zero runtime errors.
- Bumped version to `0.6.0` across `manifest.json`, `package.json`, `package-lock.json`, and `versions.json`.

### 2026-12-26 — `0.7.0` Drag Reordering, Expense Editing, Inline Math, Budget Moves & Searchable Breakdown
- **Pure logic & storage (`src/logic/money.ts`, `src/logic/reorder.ts`, `src/logic/budget.ts`, `src/logic/treemap.ts`, `src/storage/vaultStore.ts`):** Added `parseMoneyTerm`, `hasMoneyExpression`, `evaluateMoneyEquals`, and `+`/`-` expression support in `parseMoneyInput` / `expandMoneyShorthand`; added `reorderItemsByIds` (subset-preserving slots), `computeDragDropIndex` (single-/multi-column), and `computeAutoScrollVelocity`; added `movePocketBudgetInPlan` and `filterMonthExpenses`; included `id` on `TreemapTile.mergedItems`; added `updateExpense`, `movePocketBudget`, `reorderMonthPockets`, `reorderRecurringPockets`, and `reorderFunds` in `VaultStore`.
- **Drag-to-reorder (`src/views/dragReorder.ts`, `src/views/FinPlansView.ts`, `styles.css`):** Single-pointer touch long-press (`280ms`, scroll lock, contextmenu suppression, haptic pulse) and desktop mouse drag (`6px` / `220ms`) across Pockets (`active` / `depleted` / `all` zones; treemap kept outside `.finplans-pocket-list`), Recurring templates, and Funds. Uses real-card lift with containing-block offset calibration, independent `scale` lift/settle Web Animations (zero drag lag), FLIP sibling animations, edge auto-scroll RAF loop, `Escape` cancel restoring via `initialOrder`, and external-sync refresh suppression. Removed mobile touch long-press context menus on Pocket & Fund cards (mobile actions live strictly inside modal `⋮`; desktop keeps right-click + hover `⋮`).
- **Inline math, edit expense, move budget & searchable Breakdown (`src/modals/moneyInput.ts`, `src/modals/ExpenseEditModal.ts`, `src/modals/MoveBudgetModal.ts`, `src/modals/PocketExpensesModal.ts`, `src/views/FinPlansView.ts`, `styles.css`):** Added `attachMoneyMathInput` (focus-safe inline `+`/`−` buttons, `=` collapse, `k`/`K` expansion, live `= <amount>` preview with `"Amount must be greater than 0"` for zero when `allowZero: false`) wired across all input modals and setup income; added `ExpenseEditModal` (preserving file path & `createdAt`, supporting pocket moves) in both Manage expenses and See expenses; added `MoveBudgetModal` in pocket `⋮` menu; added live note/pocket/category search, category filter chips, multi-group removable chips, and actionable Expense map `View expenses` drill-down (plus desktop double-click).
- **CSS & review compliance:** Zero `!important`, `:has(`, `column-gap`, `row-gap`; raised search input specificity inside `.finplans-search-wrap` and allowed `.finplans-treemap-detail` wrapping on narrow viewports.
- **Verification:** `npx tsc --noEmit` (0 errors), `npm run lint` (0 errors/warnings), `npm test` (9 files, 114/114 passed including new `tests/reorder.test.ts` and expanded `tests/money.test.ts`, `tests/budget.test.ts`, `tests/treemap.test.ts`), `npm run build` (clean). Live `ObsidianDevVault` (`0.7.0`) checks: zero `dev:errors` and `dev:console level=error`; desktop drag smoke test (`0px` X/Y drift, placeholder, clean `Escape` cancel); `PocketActionModal` `+`/`−` buttons, `= ৳430` preview, and `=` collapse verified; Expenses search filtering and clear verified; mobile emulation and simulated `has-native-chrome` DOM checks confirmed zero overflow and treemap below pockets. (Note: `dev:screenshot` on unfocused macOS Electron returned stale compositor frames for modal overlays and `UnknownVizError` under mobile emulation; DOM geometry and computed styles were verified directly.)
- Bumped version to `0.7.0` across `manifest.json`, `package.json`, `package-lock.json`, and `versions.json`.

### 2026-12-26 — `0.7.1` Android Touch Drag-to-Reorder Fix
- **Root cause:** `src/views/dragReorder.ts` previously added `doc.addEventListener("touchmove", ..., { passive: false })` inside `beginDrag()` (280ms *after* `touchstart`) and relied on Pointer Events + late `setPointerCapture` on touch. On Android Chromium WebView, touch-event-handler regions are locked in at `touchstart`, so late-attached `touchmove` listeners could not stop compositor scrolling — causing the card to float up and then immediately lose the gesture to page scrolling.
- **Fix (`src/views/dragReorder.ts`, `styles.css`):** Pre-registered Touch Events (`touchstart` passive, `touchmove` `{ passive: false }`, `touchend` `{ passive: false }`, `touchcancel`, and capture-phase `contextmenu`) directly on `listEl` at mount time before any touch starts; tightened `TOUCH_MOVE_CANCEL_PX` from `10` to `8` (inside Android touch slop); kept normal swipes un-prevented so native scrolling works at rest; synchronously called `evt.preventDefault()` + `evt.stopPropagation()` on `touchmove` while dragging (blocking both Android scrolling and Obsidian mobile swipe drawers) without calling `setPointerCapture` on touch; kept Pointer Events isolated to mouse/pen (`pointerType !== "touch"`); added `.finplans-is-dragging` `touch-action: none`, `overscroll-behavior: contain`, and `user-select: none` guards in `styles.css`.
- **Review-bot warning cleanup (`src/views/FinPlansView.ts`, `styles.css`):** Replaced `(map.win as Window & typeof globalThis).ResizeObserver` with a narrow `ResizeObserver` property type cast (zero `globalThis` tokens in `src/`), and replaced `display: contents` on `.finplans-summary-pair` at `780px+` with a `minmax(310px, 1.5fr) minmax(0, 2fr)` two-track grid on `.finplans-summary-section`.
- **Verification:** `npx tsc --noEmit` (0 errors), `npm run lint` (0 errors/warnings), `npm test` (9 files, 114/114 passed), `npm run build` (clean), CSS scan clean. Live `ObsidianDevVault` (`0.7.1`) checks: desktop mouse drag verified (`0px` X/Y drift, clean `Escape` cancel); mobile emulation `TouchEvent` test verified normal swipe stays un-prevented (`swipePrevented: false`, `swipeFloated: false`) while long-press drag locks scroll (`dragPrevented: true`, `dyErr: 0`, placeholder shifts to slot 1, clean `touchcancel` restore), with zero `dev:errors`.
- Bumped version to `0.7.1` across `manifest.json`, `package.json`, `package-lock.json`, and `versions.json`.

### 2026-12-30 — `0.7.2` Mobile Input Modal Keyboard UX
- **Compact mobile modal header chrome (`src/modals/keyboardLayout.ts`, `styles.css`, all input modals):** Added `setModalHeaderSubtitle` (reusable `.finplans-modal-title-sub` inside `titleEl` with `primaryNegative` error tint) and `attachModalHeaderMoreButton` (top-left `44×44` `⋮` button in `PocketActionModal` and `FundActionModal`, cleaned up in `onClose()`). Hidden on desktop so desktop layout stays unchanged; on mobile input modals (`.finplans-modal-input`), redundant `.finplans-modal-meta` cards are hidden (leaving non-input modals `PocketExpensesModal` and `FundHistoryModal` intact), header height trims to `48px`, segmented tabs to `36px`, footer padding to `8px 0 10px`, and top container safe-area padding to `12px`.
- **Keyboard scroll runway & decimal→QWERTY re-settling (`src/modals/keyboardLayout.ts`, `src/modals/moneyInput.ts`, `styles.css`):** Upgraded `waitForKeyboardSettle` with a `450ms` post-focus re-settle listener window (keeping `fallbackTimer` at `380ms` unless `measured` is true and scheduling an immediate `requestAnimationFrame` scroll when already settled), removed premature `cancelPending = null` inside `attachKeyboardSafeFocus` so follow-up resizes stay cancellable on `blur`, added unmeasured fallback modal cap (`calc(52dvh - max(12px, ...))`), updated measured keyboard cap to matching `12px` top/bottom margins (mirrored under `body.is-mobile.has-native-chrome`), and added `24px` bottom scroll runway (`padding-bottom` / `scroll-padding-bottom`) on `.finplans-modal-body` while the keyboard is open.
- **Keyboard action hints & IME safety (all 7 input modals):** Added `enterkeyhint="next"` on primary fields and `enterkeyhint="done"` on final fields across `PocketActionModal`, `FundActionModal`, `IncomeActionModal`, `ExpenseEditModal`, `MoveBudgetModal`, `PocketFormModal`, and `FundFormModal`, plus `!evt.isComposing` guards on `Enter` focus-advance handlers in `PocketFormModal` and `FundFormModal`.
- **Verification:** Added 2 `computeScrollTargetTop` unit tests in `tests/keyboard.test.ts` (shrunk fallback modal body + incremental decimal→QWERTY follow-up scroll). `npx tsc --noEmit` (0 errors), `npm run lint` (0 errors/warnings), `npm test` (9 files, 116/116 passed), `npm run build` (clean), CSS scan clean. Live `ObsidianDevVault` checks: plugin reloaded with zero `dev:errors`/`dev:console level=error` and command icon `"wallet"`; desktop `PocketActionModal` kept `.finplans-modal-meta` (`flex`) while hiding `.finplans-modal-title-sub` and `.finplans-modal-header-more-btn` (`none`) with `enterkeyhint="next"`/`"done"`; mobile emulation (`dev:mobile on`) hid `.finplans-modal-meta`, centered `.finplans-modal-title-sub` cleanly between the `44×44` header `⋮` button (`l: 19..63`, `20px` gap) and Obsidian 1.16's right `.modal-header-button` (`l: 1409..1441`, `22px` gap), applied the `52dvh` fallback cap (`467.96px` at `923px` height, `420.96px` under simulated `has-native-chrome`) and `24px` bottom scroll runway, and scrolled `.finplans-modal-body` from `0` to `74px` on `#finplans-expense-note` focus when constrained to `330px` so the input sat fully inside the body `24px` above the pinned footer. Restored `dev:mobile off`.
- Bumped version to `0.7.2` across `manifest.json`, `package.json`, `package-lock.json`, and `versions.json`.
