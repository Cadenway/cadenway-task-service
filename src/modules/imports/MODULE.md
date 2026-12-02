# Imports

## Purpose

Brings the work of Trello, Jira and CSV exports into a space (`openapi/public/imports.yaml`):
reserves the upload, reads the uploaded file from storage-service, analyzes it, maps its statuses
and people, and writes every list, task, subtask, checklist item, label and comment within the
bounds of a task, with one report row per source item. The stored file belongs to
cadenway-storage-service; lists, tasks and comments are written by their owning modules.

## Public entry points

None.

## Owned tables

| Table                | Key                                      | Organization scoping                                     |
| -------------------- | ---------------------------------------- | -------------------------------------------------------- |
| `import_uploads`     | `(organization_id, id)`                  | `organization_id`, policy of the kit, enabled and forced |
| `imports`            | `(organization_id, id)`                  | `organization_id`, policy of the kit, enabled and forced |
| `import_report_rows` | `(organization_id, import_id, position)` | `organization_id`, policy of the kit, enabled and forced |

`migrations/0029_onboarding_imports.sql` creates them. `imports_active_index` keeps one import per
person outside the terminal states and `imports_upload_index` one import per reservation;
`migrations/0030_import_reconciliation.sql` adds the two partial deadline indexes of the
reconciliation. The
report rows go with their import. The erasure of a deleted organization empties the three tables.

## API

Every route takes the internal token of `api-gateway` with a `user` actor and an organization, and
answers `404 http.not-found` while `TASK_IMPORTS_ENABLED` is off.

| Operation                     | Success                                     |
| ----------------------------- | ------------------------------------------- |
| `reserveImportUploadInternal` | `201`, `Location`, `Idempotency-Key` replay |
| `createImportInternal`        | `201`, `Location`, ETag, replay             |
| `listImportsInternal`         | `200`, cursor bound to person and order     |
| `getImportInternal`           | `200`, ETag                                 |
| `remapImportColumnsInternal`  | `202`, ETag, optional `If-Match`            |
| `startImportInternal`         | `202`, ETag, optional `If-Match`            |
| `cancelImportInternal`        | `200`, ETag, optional `If-Match`            |
| `getImportReportInternal`     | `200`, `text/csv`, `Content-Disposition`    |

A keyed reservation or creation checks the person in the membership copy before the interceptor
replays a stored answer. Another person's import, or one ended more than 30 days ago, answers
`404 import.not-found`.

## Events emitted

None of its own. A run appends, through the owning modules, `list.created.v1` and
`task.created.v1` with `importId`, and no `task.assigned.v1` or `comment.created.v1`.

## Events consumed

None. Four job queues of `src/config/job-queues.ts`:

- `task.analyze-import` (one per import generation) reads the file through
  `readImportSourceInternal` and stores the analysis or the failure;
- `task.run-import` (one per import) writes the import;
- `task.delete-import-source` (one per reservation) calls `deleteImportSourceInternal` once an
  import ends;
- `task.reconcile-imports` (a system schedule every five minutes) settles, across organizations,
  the imports whose deadline passed while no request or job settled them.

The analysis and the run retry three times; on their last attempt any failure, the database
included, fails the import with `internal-error` in a transaction of its own. When even that
cannot be written, the job becomes a dead letter of `task.analyze-import.dead-letter` or
`task.run-import.dead-letter` and the reconciliation settles the import `failed` (`timed-out`)
within five minutes of its 10-minute deadline, with the deletion of its file: an operator only
drops the dead letter, after checking the import is terminal. A dead letter of the deletion needs
nothing: Storage deletes the file 48 hours after its transfer expired. A dead letter of the
reconciliation needs nothing either: the next occurrence goes on with what is left.

## Invariants

- Parsing, analysis and planning are pure: the same bytes, options, analysis, mapping and write
  context give the same plan.
- A planned task never exceeds the limits of a task: 300-character name, 50,000-character
  description, 20 labels of 32 characters, 20 assignees, 100 checklist items of 300 characters,
  5,000-character comments, three levels and 25 direct subtasks. Each adjustment is reported.
- Only members other than guests reserve, create, re-analyze, start or cancel; only the creator
  reads an import. Mapped accounts are current members other than guests at `start` and again in
  the write transaction.
- The report encodes every `sourceRef` cell as the contract's spreadsheet-safe cell encoding says.

## Transactions

Each request runs in one tenant transaction: the person's membership, the import locked
`FOR UPDATE` for a write, its deadlines settled, the change, and its jobs. Reservations and the
active import are counted under a transaction advisory lock of the person. A read locks the import
only when a deadline passed, so polling never waits for the write of a run.

The run reads the file outside any transaction, then one tenant transaction locks the import,
checks it still `running`, checks the importer's `edit` with the space held `FOR SHARE`, reads the
statuses and the mapped memberships again, and writes the lists, tasks, comments, activity entries,
outbox facts, report rows and the result. Any failure rolls all of it back and fails the import in
a new transaction. A cancellation either commits first, and the run writes nothing, or waits and
finds the import ended.

## Decisions

- The lifecycle deadlines are settled on read and write (`Import.settle`), and every five minutes by
  the reconciliation: an analysis or a run older than 10 minutes fails with `timed-out`, a `ready`
  import expires 24 hours after its first analysis. Every terminal transition enqueues the deletion
  of the file in its transaction. `start`, `cancel`, the column re-analysis and the report commit
  a passed deadline in a transaction of their own before they may refuse the import.
- The readers bound the source while they read it: 20,000 records or cards at most, skipped rows
  included (`task-limit-exceeded`), 50,000 code points per cell, 101 cells per record, and 20,000
  comments kept, the others only counted (`comment-limit`).
- Imported comments keep their task at version 1: they are part of its creation.
