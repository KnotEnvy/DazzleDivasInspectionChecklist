# Dazzle Divas v3

Updated: December 14, 2026

## Status
`v3` is the active production app for Dazzle Divas field operations and back-office management.

This codebase now supports live daily operations across scheduling, checklist execution, completed-work review, and the first production finance workflow. Treat it like business infrastructure with real production data, not as a sandbox for broad rewrites.

## December 14 Field & Client Proof Release
- Admins can create a read-only shareable Completion & Photo Report link from a completed checklist in History review (Share proof report panel), with 1-tap Copy Link and native Share (Capacitor Share sheet in the phone app, Web Share API in browsers, copy fallback).
- Public links live at `/r/:token`, use a 256-bit random token (43-char base64url), default to a 30-day expiry (7 days / 30 days / never selectable), and can be revoked; unknown, expired, revoked, or non-completed links all return the same "not available" state.
- The public report exposes only property name, address, property-local completion time, room-by-room proof photos, and task-level flagged issues. Finance, payroll, worker rates or names, admin/room/checklist notes, property notes, and access/entry instructions are excluded, entry codes typed into issue notes are redacted server-side, and the payload is built from an explicit allowlist in `packages/backend/convex/lib/proofReportShare.ts`.
- Photos purged by the 60-day retention show "Photo no longer available"; already-copied photo URLs remain valid until that purge even after a link is revoked.
- The service worker is not registered for `/r/` visitors so clients do not precache the app.
- Worker job cards in both editions and My Schedule add a 1-tap Navigate button (Apple Maps on iOS/iPadOS, Google Maps on Android/desktop) and a quick entry chip that copies the extracted entry code (or full access instructions when no single code is found) with haptic feedback; codes stay masked until tapped, re-mask after 30 seconds, and copy works offline.
- `jobs.listMyUpcoming` also returns `propertyEntryMethod` and `propertyAccessInstructions` for the signed-in user's own schedule, with day lists ordered by start time and numbered stops.
- Schema change is additive only: new `proofReportShares` table (indexes `by_token`, `by_inspection`). Deploy Convex before the matching Cloudflare frontend.

## October 14 Payroll Print Release
- Finance Payroll and worker My Pay support weekly, calendar-month, and yearly print/PDF statements.
- Statements contain worker/company identity, period dates, approved gross earnings, approved jobs, combo rooms, units, and Hours Paid only. Individual jobs and hourly/time analysis are excluded from all printed periods.
- Current-period output ends on the preparation date; completed periods end at their calendar boundary. Payroll weeks use local Thursday-to-Wednesday boundaries, including daylight-saving transitions.
- This is a frontend-only change using the existing approved-pay queries; existing weekly print links remain valid.

## Production Summary
Currently live and actively used:
- admin staffing, property, template, schedule, and disposable-job management
- cleaner and inspector checklist execution
- proof photo capture and room-level notes
- admin completed-checklist review and photo saving/export
- 60-day backend photo retention with daily storage and orphan cleanup
- offline queueing and replay for field work
- invite-based staff onboarding
- admin finance tracking for payroll, revenue, and job-level finance review

July 16 feedback batch (deployed to Convex production and Cloudflare Pages):
- untouched started checklists can be stopped safely and restarted later; stopping is blocked after any task, note, issue, room, or photo is marked
- dispatch controls support a primary assignee plus additional team members that admins can add or remove
- admin notifications surface job starts and completions from a mobile-responsive header panel that stays above normal application screens
- inactive, unused staff accounts can be permanently deleted through indexed reference checks; accounts with operational/history references remain protected without scanning entire production tables
- jobs do not become overdue until after 4:00 PM on their scheduled day
- payroll payee details can collapse and payroll can be reviewed across previous Thursday-to-Wednesday weeks or calendar months
- the admin Week Ahead chart filters the operations panel by day, and the worker seven-day schedule no longer stretches short days to match busier days
- Daily Spark is visible to admins and field staff and uses a completely new 100-message rotation

July 24 invoicing rollout (deployed to Convex production and Cloudflare Pages):
- admin-only `Invoices` section with invoice dashboard, client directory, outstanding/overdue/paid metrics, and status filters
- invoice clients store bill-to details, payment terms, and explicit property mappings
- invoices support manual line items plus one or more approved jobs for the same client
- invoice item descriptions support multiline service and linen-package details in the editor, preview, and print/PDF output
- completed History finance review can start an invoice after a job is approved
- invoices move through `DRAFT`, `OPEN`, `PAID`, and `VOID`; overdue is derived for open invoices past their due date
- paid invoices can be corrected back to open with a required reason, and invoice lifecycle changes keep an audit trail
- invoice output uses the Dazzle Divas logo, website, terms link, payment instructions, and a letter-size print view for browser `Save as PDF`
- Finance Overview now shows outstanding invoice value and cash collected this month without double-counting job revenue
- linked jobs cannot be placed on more than one non-void invoice, and invoiced job history cannot be deleted until the invoice is voided
- automatic numbering begins at `1017` to follow the latest supplied reference invoice; admins can enter a different unique number manually

August 4 worker Pay and admin Payroll rollout (deployed to Convex production and Cloudflare Pages):
- cleaner- and inspector-only `Pay` navigation with weekly, monthly, and year-to-date approved earnings history
- worker navigation labels this self-service section `My Pay`
- Admin Finance Payroll shows the same per-employee combo-room, unit, Hours Paid, Paid-Hour Rate, Actual Hours Worked, and True Hourly Wage totals for the selected week, month, or year-to-date period
- admins can open, print, or save the same totals-only weekly pay stub from an employee card while viewing Payroll by week
- weekly Thursday-to-Wednesday summaries showing approved jobs, locked property combo rooms, one unit per job, approved pay, and Hours Paid without exposing per-job breakdowns
- Paid-Hour Rate compares approved pay to Hours Paid, while True Hourly Wage compares approved pay to actual checklist time from start through completion
- printable weekly summary pay stubs that can be saved through the browser `Save as PDF` destination
- worker queries expose only the signed-in worker's approved payroll records and use a bounded completed-job index instead of scanning all payroll history
- worker totals reuse the same locked room-combo and approved-pay snapshots shown in Admin Payroll; checklist-room rows are not counted
- team jobs divide combo rooms, the one job unit, unit pay, and approved pay evenly; each teammate receives the shared checklist's full elapsed time because individual arrival/departure times are not recorded
- inspector pay profiles and completed-inspection payroll approval are supported without adding inspector work to cleaning revenue or invoicing
- validation completed with frontend/backend typechecks, the production web build and bundle gate, 86 tests, and rollout smoke coverage
- development `dev-cleaner@dazzledivas.test` has a 56-job sanitized production-derived Pay fixture for acceptance testing; it contains approved finance/timing metrics only, uses a development property, and was populated with production reads plus development-only writes

Earlier production improvements that matter:
- quick-add turnover supports B2B jobs, default 10:00 AM starts, automatic 4-hour windows, cleaner multi-assignment, and a two-step create confirmation
- checklist start rules now block future jobs until the due date and only allow starts beginning at 7:00 AM local property time
- cleaners can have up to 3 active checklists and inspectors up to 5
- Android workers now get a camera-targeted capture flow instead of being pushed into gallery-only behavior
- room completion now advances to the next room in list order without auto-expanding it
- history cards show the cleaner name for finished work
- finance now includes property-level revenue settings, cleaner and inspector pay profiles, job financial review/approval, revenue views, payroll views, and Thursday-through-Wednesday weekly payroll grouping
- photo retention removes photos older than 60 days every day and deletes unreferenced photo storage after a seven-day upload grace period

Current emphasis:
- keep production stable while improving workflows from real cleaner/admin feedback
- tighten admin throughput and reduce small sources of friction
- improve field confidence on mobile capture, progress, and completion flows
- keep finance accurate, understandable, and easy for admins to operate
- pilot the invoicing workflow with real clients before treating it as the replacement for the external invoice website
- maintain rollout discipline across separate Cloudflare and Convex deploys
- keep Convex photo storage, bandwidth, and plan pressure under active review

## Stack
- Web: React 19 + Vite 6 + Tailwind 4 + React Router 7
- Backend: Convex functions + Convex Auth + Convex storage
- Runtime/package manager: Bun workspaces
- Shared package: `@dazzle/shared`

## Photo Retention And Capacity
- Proof photos are retained for 60 days.
- Convex runs the retention purge daily at `06:00 UTC` and the orphaned-file cleanup daily at `06:30 UTC` from `packages/backend/convex/crons.ts`.
- Retention code lives in `packages/backend/convex/photoRetention.ts`, `packages/backend/convex/photoRetentionBatches.ts`, `packages/backend/convex/photoOrphanCleanup.ts`, `packages/backend/convex/photoRetentionAdmin.ts`, and `packages/backend/convex/lib/photoRetention.ts`.
- The purge deletes Convex storage objects and matching `photos` rows, then recomputes room photo counts without reopening completed rooms.
- Orphan cleanup scans the full `_storage` table, requires a complete scan before deleting, rechecks `photos.by_storage_id` immediately before each deletion, and preserves unreferenced uploads for seven days.
- The manual purge action is guarded by `PHOTO_RETENTION_PURGE_TOKEN`; only set that env var temporarily for an intentional production cleanup and remove it immediately after the run.
- Last manual production cleanup: August 28, 2026, 60-day cutoff `2026-06-30T01:06:21.899Z`, deleted 4,659 photos / 1,503,481,028 bytes across 1,922 room inspections, then deleted 5 orphaned files / 3,064,568 bytes. Both actions completed with `0` failures; the temporary token was removed. Final verification found 4,279 storage objects matching 4,279 photo rows, `0` orphans, `0` missing files, and 1,751,839,799 stored bytes.

## Repo Layout
```text
v3/
  apps/
    web/
  packages/
    backend/
    shared/
  scripts/
```

## Active Docs
- [FINAL_TEAM_HANDOFF.md](./FINAL_TEAM_HANDOFF.md)
- [NEXT_TEAM_HANDOFF.md](./NEXT_TEAM_HANDOFF.md)
- [README.md](./README.md)

Older rollout, setup, and checkpoint docs live in `archive/` for reference only.

## Guardrails
- Do not wipe production data.
- Do not delete templates unless explicitly requested.
- Do not break completed-history integrity.
- Do not break offline queue/replay behavior.
- Do not casually change auth, env wiring, or redirect behavior.
- Do not assume a frontend deploy also updated Convex production.
- The worker Pay rollout changed the Convex schema and added `jobs.by_status_completed_at`; production was deployed backend-first on August 4, 2026. Future changes to this workflow still require Convex before the matching Cloudflare frontend.
- Worker Pay must remain self-only and approved-only. Do not expose admin notes, client revenue, gross margin, or another worker's payroll.
- Hours Paid are `approved property combo rooms + one unit per job`; Paid-Hour Rate is `approved pay / Hours Paid`. True Hourly Wage is `approved pay / recorded checklist elapsed hours`, using explicit inspection `startedAt` when present, falling back to creation time for older checklists, and using `completedAt` as finish.
- When checklist timing is missing or invalid, exclude both that job's pay and time from True Hourly Wage and show timed-job coverage. Never divide all pay by partial hours.
- Admin Payroll hourly totals must stay aligned with worker Pay: approved snapshots and team splits drive Hours Paid, while only timed-job pay and elapsed checklist time drive True Hourly Wage.
- The invoicing build adds Convex tables, indexes, queries, and mutations. Deploy Convex production before the matching Cloudflare frontend, then smoke-test invoice creation before operational use.
- Do not delete an invoiced job from History; non-void invoice links intentionally block that deletion.
- Do not reuse an invoice number or attach a job to multiple non-void invoices.
- The July 16 feedback batch required a coordinated Convex and Cloudflare rollout; both sides were deployed on July 16, 2026.
- Treat Convex plan-limit and bandwidth warnings as operational issues.
- Do not leave `PHOTO_RETENTION_PURGE_TOKEN` set after a manual purge.
- Shared proof reports must stay allowlist-only: never add finance, payroll, worker identity, notes, or access/entry details to `getSharedProofReport`.
- Prefer narrow, additive changes over rewrites.

## Local Setup
```bash
cd v3
bun install
bun run dev
```

If you need to run pieces separately:

```bash
bun run dev:backend
bun run dev:web
```

## Verification
Use these before shipping meaningful changes:

```bash
bun run test
bun run typecheck
bun run typecheck:backend
bun run build:web
```

For rollout smoke coverage:

```bash
bun run smoke:rollout
```
