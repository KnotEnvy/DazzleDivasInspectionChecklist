# Duplicate jobs: what is fixed and what needs a decision

## Fixed on this branch

- **Guest arrival on B2B jobs** is now 4 PM at the property. It used to be 4 PM on the server's clock, so on a UTC server a New York deadline was saved as 11 AM or noon.
- **Moving a plan job, then generating again,** no longer fills the old slot with a second job. A moved job now remembers its slot in `planOccurrenceStart`, a new optional field with its own index.

Tests: `packages/backend/convex/jobScheduling.test.ts`.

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

The create form has a confirm step and disables its button while saving, so an accidental double click is already covered.
