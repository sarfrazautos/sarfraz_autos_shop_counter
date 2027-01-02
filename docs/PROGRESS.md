# Shop Counter progress

Read this file and [AGENTS.md](../AGENTS.md) before resuming. Update this file after every major task. Record completed work, pending work, decisions, changed paths, verification results and the next step. Keep credentials and customer data out of this file.

## Current status

### Sidebar page search

- Replaced the admin product shortcut beside New Sale with a Shadcn page search dialog. Uses existing navigation destinations and local filtering, with no new dependencies or database changes.
- Changed `src/components/app-sidebar.tsx`, added `src/components/sidebar-page-search.tsx` and updated this file.
- TypeScript and targeted lint passed. Chrome showed both attendance suggestions, Enter opened Daily Attendance, and Escape closed the reopened dialog.
- Optional next check is touch navigation in the mobile sidebar.

### Sidebar navigation

- Highlighted the current page, clarified labels, added collapsed tooltips and reduced the alerts panel to one shortcut. Corrected the New Purchase selection. Kept session-based menu filtering.
- Changed `src/components/app-sidebar.tsx`, `src/components/app-shared.tsx`, `src/components/nav-group.tsx`, `src/components/latest-change.tsx`, `src/app/(pages)/dashboard/purchases/new/page.tsx` and this file.
- TypeScript passed. Verified the Orders highlight and Products submenu in desktop Chrome. Removed an unused icon flagged by lint. No database changes.
- Next visual check when available is the mobile sidebar and dark theme.

### Orders refresh

- Added a refresh icon beside Top selling report in `src/components/Orders/order-view.tsx`. Updated `docs/PROGRESS.md`.
- Anyone with Orders access can reload the current list and totals without resetting pagination or filters. Other cached order lists are marked stale. No database changes.
- Browser check confirmed the button disables during refresh and re-enables with the status filter unchanged. TypeScript passed. ESLint reported the existing unused branch setter warning.
- Optional next check during normal use is to verify a newly saved staff order appears on page one after refresh. No test orders were created.

### Orders loading state

- Replaced kinetic text with Shadcn skeletons in `src/components/Orders/order-view.tsx` and `src/components/Orders/order-table.tsx`. Updated `docs/PROGRESS.md`.
- Reused the seven table headers and existing page size so placeholders follow the order layout. Queries and database operations are unchanged.
- TypeScript and whitespace checks passed. ESLint reported two existing warnings about an image and an unused branch setter. An isolated render checked 12 placeholder rows and the empty result.
- Pending visual check on the next browser run. Reload Orders and verify the transition to populated rows at desktop and narrow widths.

Backend pagination Phases 1–3 and Stock Alerts are complete locally. The next design session should start with the page the user identifies. Deployment has not been verified.

## Design direction for future sessions

- Continue improving the dashboard, reports and shop workflows page by page. Earlier design work covered the dashboard, Aging, Counter, Top Selling, Notifications and Balance Sheet.
- Remove hardcoded sample figures, decorative badges, repeated headings, unnecessary instructions and filler text. Keep essential labels, financial context, validation, permissions and every necessary action.
- Use real shop data for totals and charts. Show clear loading, empty and error states. Never present missing data as a genuine zero.
- Prefer existing Shadcn UI components. Add a missing Shadcn component only when it helps. Reuse the shared pager and the existing theme.
- Use available width for data-heavy pages. Keep consistent spacing, aligned labels and inputs, readable tables and right-aligned amounts. Keep currency and amounts together. Avoid excessive gradients, bright colors and decorative clutter.
- Check narrow screens, long product names, large amounts and keyboard entry. Preserve business rules, print layouts, exports and admin-only visibility during visual changes.
- Explain changes in simple language with a short table when useful.

## Completed tasks

- Consolidated project notes in `docs/`. Verified all four files matched their original contents after moving them, then updated this progress log. The root README links to the documentation and AGENTS.md points future sessions here.

- Dashboard work included analytics and charts. The dashboard changes predate pagination.
- Phase 1 covered Customer Ledger, Vendor Ledger, Suppliers & Vendors, both aging reports, courier history and unpaid courier invoices.
- Phase 2 covered Sales Returns, Purchase Entry, Price Updater, Branch Transfers, Bank Ledger, Cash Receiving and Claim Management. Purchase imports now match products at upload time.
- Phase 3 covered Product Details, Profit & Loss, the reorder list, negative-stock purchase items and Cash Register. Product history totals include records beyond the old 100-row limit. Suggested opening cash uses the latest qualifying earlier closing.
- Stock Alerts now uses 25 products per page with an exact count across all qualifying products. Rows sort by stock quantity, name and product ID. The badge, visible range and reorder status are independent of inbox and reorder pagination. Inbox page size remains 12.
- Added the design guidelines above for the next session.

## Important decisions

- Preserve existing records and balances. No schema changes were needed for pagination. Leave the 23 historical discrepancies untouched. Use isolated data for tests and get approval before schema changes.
- Each shop has its own database. Keep manual transfers independent of other shops.
- Use Shadcn components where available. Default to 25 rows for the newly paginated lists. Aging reports retain 12.
- Keep totals across all matching records. Preserve full statement exports, purchase list imports and saved closing reports. Missing historical costs can still make profit unavailable.
- Price Updater selects all on the visible page and retains individual selections across pages. Claim actions apply to selected entries or the current page. Summary mode pages by product.
- Defer pagination for small team, staff, rider and bank account lists. Keep the latest 50 rider locations unless full history is requested. Dashboard summaries and top-selling rankings are deliberately limited.

## Pending tasks and next steps

1. Verify Notifications in an isolated browser session. Check the Stock Alerts count, page controls, queued indicators and switching between tabs. Earlier pagination screens still need visual checks for filters, selections, printing and exports.
2. Continue design improvements when the user selects the next page. The remaining small lists are deferred.

## Verification

The Stock Alerts run passed 240 isolated checks, including the earlier 231 checks. The test returned 68 unique alerts in pages of 25, 25 and 18. TypeScript and ESLint on the three notification files passed. Browser testing remains pending. No live database, balance or schema changes were made.

Run from the project root in PowerShell. The test script uses in-memory PGlite with synthetic records and replaces the application database connection. If the temporary dependency directory is gone, provide @electric-sql/pglite 0.3.14 in a separate test directory and adjust NODE_PATH.

```powershell
$env:NODE_PATH="$env:TEMP\shop-counter-isolated-73df\node_modules"
node scripts/test-financial-postings.cjs
node node_modules/typescript/bin/tsc --noEmit --pretty false --incremental false
git -c core.safecrlf=false diff --check
```

## Modified files

### Documentation organization

- Moved `PROGRESS.md`, `HANDOFF.md`, `MULTI_BRANCH_SETUP.md` and `SHOP_COUNTER_REVIEW.txt` from the project root into `docs/`. The handoff remains local and ignored by Git.
- Updated `README.md`, `AGENTS.md` and `docs/PROGRESS.md`. Application code and database records were untouched by this task.

### Stock Alerts and design handoff

- `src/app/api/notifications/route.ts` computes stock totals and page rows in one read, and clamps the inbox page to the available range.
- `src/lib/api/notifications/notifications-api.ts` carries stock page requests, alert data and counts, and defines notification request types.
- `src/components/Notifications/notifications-view.tsx` displays the count, range and independent stock controls.
- `scripts/test-financial-postings.cjs` covers empty results, the threshold boundary, ties, queued items, invalid pages and independent inbox pagination.
- `docs/PROGRESS.md` records the work and the design direction.

Check `git status --short` before continuing and preserve existing edits.
