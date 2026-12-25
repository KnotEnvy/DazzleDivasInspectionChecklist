# Duplicate jobs: what is fixed and what needs a decision

## Fixed on this branch

- **Guest arrival on B2B jobs** is now 4 PM at the property. It used to be 4 PM on the server's clock, so on a UTC server a New York deadline was saved as 11 AM or noon.
- **Moving a plan job, then generating again,** no longer fills the old slot with a second job. A moved job now remembers its slot in `planOccurrenceStart`, a new optional field with its own index. This covers moves made on the schedule, by an approved work-order email and from the review queue. If a job is moved onto a later week's start time, that later week is still created.

Nothing is ever matched on property, date or time window alone. A plan job is recognised only by its plan and the slot it was made for. Overlapping windows and separate manual jobs are left as they are.

Tests, all with invented data: `packages/backend/convex/jobScheduling.test.ts`. They also check that:

- a moved or cancelled visit keeps its cleaners, and later visits do not change
- two manual jobs in the same window both stay, also beside a plan job
- a touch-up and a departure clean in the same window stay separate
- the same unit number in two buildings is two places
- the B2B deadline falls between 15:59 and 16:01 in New York, in winter and summer

**Before deploying:**

- Jobs already saved keep their old deadline. Saving a job's schedule again corrects it. A bulk correction would write to production, so it is not included.
- Plan jobs moved before the deploy have no remembered slot. Check the next 14 days after the first generate.
- This adds a schema field and an index. Nobody has checked them against the live deployment.

## Needs a decision

The code still allows these. Each could be a mistake or a real need.

| Situation | Today | Options | Suggested |
| --- | --- | --- | --- |
| A manual job for a property that already has that type of job that day | Both are kept | Allow, warn and let the admin confirm, or block | **Warn.** A second clean on the same day can be real |
| A manual job, then generating the plan for that day | Both are kept | Skip the plan job, or create it and flag both | **Flag both.** Skipping could lose a clean |
| A plan's start time changes after its jobs exist | The old jobs stay and new ones appear at the new time | Move the untouched future jobs, or keep the old ones and skip those days | **Move the untouched ones** after the admin sees a preview |
| A generated job is deleted, then the plan is generated again | The job comes back | Treat delete as "skip this date", or as "make it again" | **Skip this date.** Cancelling already works this way |

## Gaps this branch does not fix

- **Only email work orders carry a provider task ID.** Main now stores one in `providerWorkOrder` for those. A job typed in by hand has none, so entering the same provider task twice still makes two jobs. The safe fix is an optional task ID on the create form, matched only on provider and ID.
- **There is no "tentative" status and no touch-up job type.** Today that lives only in the notes.
- **A cleaner with overlapping jobs can block a status change.** Creating, moving and assigning allow overlaps for cleaners. Setting a job to Scheduled, In progress or Blocked from dispatch does not. Seen in a throwaway test.
- **The create form previews 4 PM in the browser's time zone,** and the schedule pages show deadlines in it too. The saved value is right. Someone working outside the property's zone sees a different hour.
- **The property form accepts a blank or misspelled time zone.** For B2B jobs a blank now means Eastern, and a misspelled one gives a clear error. From reading the code, plan generation would still stop on either.

The create form has a confirm step and disables its button while saving, so an accidental double click is already covered.
