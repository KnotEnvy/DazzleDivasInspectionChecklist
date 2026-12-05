# What Today represents

**Current operational record:** `jobs._id`, not a message, checklist, invoice or pay stub. The same address, client label or unit number does not establish that two requests refer to the same work order.

| Boundary | What V3 already does | What it does not establish |
| --- | --- | --- |
| Request → job | [Dispatch](apps/web/src/routes/AdminSchedulePage.tsx) uses [createManual, reassign, reschedule and updateStatus](packages/backend/convex/jobs.ts). A job has a property, time window, type, optional primary/additional assignees, intake source and client label. Assignment and schedule mutations enforce eligibility/conflict checks. Cancellation is a status change with an actor event, not deletion. | `EMAIL` is an intake label, not a mailbox, lead record, or external order identity. A guest arrival is not a cleaning order. |
| Plan → schedule | [generateJobs](packages/backend/convex/scheduling.ts) is admin-triggered. It evaluates active service plans in property time, resolves eligible defaults and skips existing plan/start pairs, archived/inactive properties and unsupported custom recurrence. [Crons](packages/backend/convex/crons.ts) handle photos, not email or automatic dispatch. | A matched email is not permission to generate, assign or move work. No automatic scheduling is added here. |
| Job → checklist → history | Worker schedule is assignment-scoped. [Start rules](packages/backend/convex/lib/jobLifecycle.ts) check job/type/assignment and the property-local start window (not before scheduled day; 7 a.m. gate); capacity is three cleaner or five inspector checklists. [Inspection creation/completion](packages/backend/convex/inspections.ts) links `jobs.linkedInspectionId`, starts work, and completes the linked job when rooms are complete. [Rooms](packages/backend/convex/roomInspections.ts) enforce tasks and required photos. Admin completion is a separate constrained path. | Seeing a job does not mean it can start. Cancelling a future job does not create a completed inspection or delete evidence. |
| Completed job → invoice → payment | [Invoice eligibility](packages/backend/convex/invoices.ts) requires completed **cleaning**, approved `jobFinancials`, and a property assigned to the invoice client. `invoiceLineItems.jobId` is optional for manual lines; another non-void invoice cannot reuse a job. Issue moves a nonempty draft to `OPEN`; recording full payment moves it to `PAID` with date, method/reference and an event. A reasoned correction reopens it. [Finance](apps/web/src/routes/FinancePage.tsx) and the [invoice editor](apps/web/src/routes/InvoiceEditorPage.tsx) already expose those records. | `issuedAt` does not prove an email was sent or received. Marking paid records a payment; it does not collect one. No partial-payment ledger was found in that flow. |
| Completed job → payroll review → history | [Finance approval](packages/backend/convex/finance.ts) snapshots room-combo units, per-combo rate, unit bonus, payroll and applicable revenue. Inputs come from property config, worker/role pay profile and admin overrides. Payroll is units × rate + bonus; approval requires completed eligible work and complete inputs. Unlocking is audited. Admin payroll and worker My Pay report approved amounts, split among assignees; paid-hour equivalents are distinct from elapsed checklist time. | Approval/pay-stub printing is not a payout. No payroll disbursement, bank transaction or independent payroll-paid ledger was found. Customer payment must not mark crew pay as paid. |

**Finance boundary rules (unchanged):**
- `OPEN` means the invoice was **issued**. It does not mean it was emailed, sent or received.
- A payment applies to the **linked** invoice only. It records payment; it does not collect money or change crew pay.
- **Approved payroll is not a payout.** Approval records the amount owed; it does not show that money moved.

**First implemented decision:** keep the signal attached to the job. Normalize the delivery, deduplicate mailbox + delivery identity, compare client/property/provider/work-order revision and date, and present a proposed cancellation. An admin can act on Today without opening several tools. Conflicts stay in Inbox; approval rechecks the job and writes its existing status event. The crew continues to use the existing schedule and checklist. Finance does not participate.

## Great Ocean Gmail (Breezeway & Track) → Inbox → Today → Schedule

The mailbox route `great-ocean-gmail` accepts both **Breezeway** and **Track** work-order notices for `great-ocean` via `matchWorkOrderEmail` in [workOrderIntake.mjs](packages/shared/src/workOrderIntake.mjs) and [workOrderUpdates.ts](packages/backend/convex/workOrderUpdates.ts). Optional live Gmail OAuth sync (`syncGmail` / `gmailStatus`) activates only when `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, and `GMAIL_REFRESH_TOKEN` are configured on the Convex deployment; otherwise Inbox operates via email paste or the 3-step Breezeway test lifecycle without throwing errors.

### Implemented behavior

| Incoming email kind | Current behavior | Effect on the job & schedule |
| --- | --- | --- |
| `schedule` — Great Ocean Breezeway or Track clean (`departure clean`, `turnover clean`, `new task`, `work order`) | Matches active property by `propertyKey`, property name, or unit; normalizes Gmail `<Message-ID>` (or hashes blank references); creates a `SCHEDULED` cleaning job assigned to **Victoria** (holding assignee) and opens a `pending` `schedule` card on Today (**Scheduled to Victoria · Assign Cleaner**). | Job is reserved immediately under Victoria (`JOB_CREATED`) so turnovers are not missed; admin picks a cleaner on Today (**Assign Cleaner**) or clicks **Keep Victoria** to log `JOB_ASSIGNED` and move the item to Decision history. |
| `reschedule` — Breezeway or Track date move (`from <dateA> to <dateB>` or `moved to <dateB>`) | Matches the unstarted `SCHEDULED` job and creates a `pending` `reschedule` card on Today showing `previousWorkDate → workDate` with an expected-state snapshot. | **Approve Date Move** rechecks the snapshot, shifts `scheduledStart`/`scheduledEnd` in the property's timezone, increments `providerWorkOrder.revision`, and writes `JOB_RESCHEDULED`. |
| `cancel` — Breezeway or Track work-order cancellation | Creates a `pending` `cancel` card on Today with an expected-state snapshot. | **Approve Cancellation** rechecks the snapshot, sets status to `CANCELLED`, writes `JOB_STATUS_UPDATED`, and **removes the cancelled job from active schedule views** (`listAdminDispatch`, `listByProperty`, and `listMyUpcoming`), while keeping audit access in Decision history and `getById`. |
| Unsupported third-party provider (`turno`, `guesty`, `hostaway`, etc.) or Namecheap work-order notice | Held for review (`review`) without creating, moving, or cancelling a job. | None. |
| Pure guest arrival/check-in or inspection notice | Ignored (`ignored`), or held in `review` if cancelled without cleaning-task cues. | None. |
| Ambiguous kind, conflicting non-directional dates, or unknown unit/property | Held for review (`review`) with sanitized reason; raw email text and door codes are never persisted. | None. |

## Click path in the native app

- Sign in as an existing admin. **Dashboard → Today → What changed?** shows a matched request, its source reference, its job, and the before/after. **Approve cancellation** is the only action that changes the job. Follow **View job in schedule** to open the correct week and see the status event in **Recent Events**.
- **Admin → Work Order Inbox → Record an incoming request** accepts a mailbox label, stable delivery reference, optional provider order ID and notice text. It retains normalized facts, not the entered message. Unknown identity, conflicting dates or an arrival cancellation stay held, without a job mutation. **Review Changes** shows pending decisions and links to **Decision history**. No mail service is configured or invoked.
- For a genuinely isolated local Convex backend only: `workOrderUpdates:seedLocalExample` is an **internal** mutation accepting `{adminId}` of an existing active synthetic admin (`.invalid` email). It also requires an HTTP loopback `CONVEX_SITE_URL` and backend flag `DAZZLE_HQ_FIXTURES=1`. It creates a dedicated sample property, December 6 and 8 jobs, and synthetic notices, deduplicated on repeat. It never looks up a real unit by name. There is no persona picker or seed control in the web app. Without a verified local backend and authenticated synthetic account, do not run the app against an unknown URL. `staging/server.mjs` is the previous logic demonstrator, **not** this app.

## V3 Live UX Edition Switcher (Staging Explorer)

Staff can compare the three first-principles UX flows live in the same app, without a separate build or data copy.

| Edition | Name in the switcher | Admin view intent |
| --- | --- | --- |
| 1 | `Edition 1: Guided One-Thumb Deck` (short label "Focus Deck") | Decision stream: intake, Victoria holder queue, and dispatch decisions one card at a time |
| 2 | `Edition 2: Spatial Runway & Jewel Bento` (short label "Spatial Bento") | Split-pane operations cockpit: 7-day runway, crew lanes, intake radar, room progress |
| 3 | `Edition 3: Joyful Butterfly Companion` (short label "Butterfly Story") | Morning briefing led by the Dazzle Butterfly, then a chronological operations river |

### How to switch

- **Flow Lab bar (top of the app).** Click `Edition 1`, `2` or `3` in the radio group. The layers button opens a comparison guide with a **Try live** button for each edition.
- **Keyboard:** `Alt+1`, `Alt+2`, `Alt+3`. These are ignored while the cursor is in a text field, so they never interrupt typing. On macOS, Option+digit usually types a symbol instead, so use the bar or the URL on a Mac.
- **URL:** `?edition=1`, `?edition=2` or `?edition=3`. The URL also accepts `focus`, `bento` and `story`. Opening a URL with the parameter saves that choice in this browser.
- **Default and persistence:** the choice is saved in this browser's local storage under `dazzle_v3_ux_edition`. A new browser or private window starts on Edition 1.

### What stays the same across editions

Switching changes the layout only. All three editions:

- use the live Convex dev/staging deployment `festive-crocodile-100`, so a job, photo or invoice created in one edition appears in the others;
- replay offline photo uploads from the same outbox;
- route Great Ocean schedule emails to the Victoria holder until an admin assigns a cleaner (see the Today section above);
- keep the Finance boundaries from the top of this file:
  - `OPEN` means the invoice was issued and is awaiting payment. It does not mean it was emailed.
  - Approved payroll means the amount is approved for payroll. It is not a payout.

Never point a local `.env.local` at `stoic-dinosaur-501`. That is the production deployment. Both `apps/web/.env.local` and `packages/backend/.env.local` should name `festive-crocodile-100`.
