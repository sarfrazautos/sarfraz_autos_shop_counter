# Shop Counter progress

Read this file and [AGENTS.md](../AGENTS.md) before resuming. Update this file after every major task. Record completed work, pending work, decisions, changed paths, verification results and the next step. Keep credentials and customer data out of this file.

## Current status

### Backup page copy cleanup

- Removed the long technical explanations from the Backup & Export page and replaced the browser-storage notice with concise guidance: “Select the reports or files you want to download.”
- Updated `src/components/backup-view.tsx`. The date validation, download status and error messages remain available because they help the user complete or troubleshoot an action.
- TypeScript, targeted ESLint and `git diff --check` passed. No database records, balances or environment files were changed.

### Export defaults and file names

- Today is the default in Pakistan time. The selected period applies to Export all too. Choose All dates for the complete history. Downloads use the configured branch code, Pakistan export timestamp and report type.
- Updated `src/app/(pages)/dashboard/backup/page.tsx`, `src/components/backup-view.tsx`, `src/app/api/backup/route.ts` and this log.
- Chrome showed today's dates. Six simulated ZIP and Excel filename checks passed with the three branch settings across midnight. TypeScript and lint passed. No database changes. No pending implementation.

### Quick export dates

- Added Shadcn shortcuts in `src/components/backup-view.tsx` and date calculations in `src/lib/backup-options.ts`. Updated this log. Pakistan dates apply to all download types. Last 7 Days includes today, This Month ends today and Last Month covers the previous calendar month. Custom and All dates remain available.
- Eight date checks, TypeScript and targeted lint passed. Chrome verified a seven-day range across New Year, incomplete custom dates blocking downloads and All dates restoring them. No live downloads or database changes.
- No pending implementation. Optional next check is the wrapped layout on mobile.

### Saved custom downloads

- Added Shadcn checkboxes, Clear and Download selected in `src/components/backup-view.tsx`. Browser storage saves only option IDs per branch. Dates still default to all dates. Individual and full exports remain available.
- Updated `src/lib/backup-options.ts`, `src/lib/branch-backup.ts` and `src/app/api/backup/route.ts` to validate selections and generate one ZIP of chosen reports and linked files using a read-only snapshot. Updated this log.
- TypeScript and targeted lint passed. Synthetic PGlite tests verified Vendors plus Inventory, mixed files and reports, invalid selections and date handling. Chrome retained two choices after reload and Clear restored the original empty selection. No live export or database changes.
- No pending implementation. Optional next check is mobile layout on a small device.

### Branch 1 export fix

- Updated `src/lib/backup-files.ts` and this log. Internal dots in filenames are supported while folder, extension and path checks remain in place.
- Isolated Export All and Product Images tests passed, including unsafe path rejection. Lint passed. In a read-only Branch 1 check, 597 distinct links passed validation with zero skipped. Extracted the affected 67,392-byte WebP from an in-memory ZIP. No database or storage writes.
- No pending code changes for this issue. Generate a fresh export to replace any previous partial ZIP.

### Admin Backup & Export (current)

- Updated `src/components/backup-view.tsx`, `src/app/api/backup/route.ts`, `src/lib/branch-backup.ts`, `src/lib/backup-files.ts`, `src/lib/backup-options.ts` and this file. Admin checks, branch isolation and read-only transactions remain in place.
- All dates is the default. From and To apply to all nine Excel downloads, three linked file archives and Export all. Both dates are inclusive in Pakistan time. Item rows follow their parent transaction. Existing accounts with selected activity are included. Balances and stock are current.
- Export all now produces an ordinary ZIP of business table JSON, a manifest, nine Excel reports and supported linked files. No password or key is needed for new exports. Authentication credentials, sessions and internal token tables are excluded. This is a business export, not a complete server recovery image. Keep old recovery keys for earlier encrypted archives.
- Verified in Chrome without downloading live data. TypeScript and targeted lint passed. Isolated synthetic PGlite and mock storage checks passed for date boundaries, invalid dates, vendor activity, linked items, file selection, all nine Excel workbooks, all three file archives, ordinary ZIP entries, interrupted file reads and denied access.
- Pending deployment check is a production-sized trial using synthetic data and storage, including large ZIP transfer limits. No production records or schema were changed.

### Admin Backup & Export (previous encrypted version, superseded)

- Added Maintenance > Backup & Export at `/dashboard/backup` with page and API admin checks. Each download uses the current deployment's database in a repeatable-read, read-only transaction. There is no branch picker, restore action, background schedule or schema migration.
- The database ZIP uses AES-256 with a new browser-generated key per download. Keep the key separately. It contains PostgreSQL public table rows as JSON, metadata and recovery notes. A matching schema is required. The nine Excel workbooks and three ZIPs for linked product images, payment slips and bills are separate, unencrypted downloads. Storage reads use only this shop's supported file references. External links are excluded.
- Changed `package.json`, `package-lock.json`, `src/components/app-shared.tsx`, `src/components/backup-view.tsx`, `src/app/(pages)/dashboard/backup/page.tsx`, `src/app/api/backup/route.ts`, `src/lib/branch-backup.ts`, `src/lib/backup-options.ts`, `src/lib/backup-files.ts` and this document.
- Verified the page in Chrome. TypeScript and targeted ESLint passed. An isolated PGlite run used synthetic data, simulated authorization and mocked object storage. All 44 fixture tables round-tripped through PostgreSQL record conversion. Tested a wrong key, protected archive entries, nine readable workbooks, three file archives, interrupted file reads, rejected cross-site requests and denied access. No live backup or database writes.
- Next operational check is a recovery drill in a separate matching database with production-sized test data and deployment limits. No production restore has been attempted.

### Admin search shortcut

- Added Ctrl+K and a Shadcn keyboard hint in `src/components/sidebar-page-search.tsx`. Mounted search around the admin sidebar in `src/components/app-sidebar.tsx` so it stays available when collapsed. Updated this file.
- Verified Ctrl+K with collapsed navigation, Escape, the visible hint and mouse activation on Vendors in Chrome. TypeScript and targeted lint passed. No database changes.
- Optional next check is a narrow screen with a physical keyboard.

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
