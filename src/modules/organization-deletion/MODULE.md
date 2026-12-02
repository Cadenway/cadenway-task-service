# Organization deletion

## Purpose

What task-service does when organization-service deletes an organization
(`asyncapi/organization-service.yaml`, the `x-consumers` entry of task-service, "Ordering of the
deletion events" and "Rollout of the deletion"):

- the deletion state of each organization, ordered by `deletionSequence`: its public intake forms
  stop at `organization.deletion-scheduled.v1` and start again at a newer
  `organization.deletion-cancelled.v1`;
- the tombstone of an organization deleted for good (`organization.deleted.v1`, final whatever
  the sequence applied), after which every event of it is dropped;
- the erasure of every tenant table of a deleted organization, in resumable batches, without any
  event (no `task.purged.v1`);
- the recovery of missed deletions from `GET /internal/v1/deleted-organizations` and reconciliation
  of intake stops through `GET /internal/v1/pending-organization-deletions` and
  `POST /internal/v1/organization-deletion-states/lookup` of organization-service;
- `GET /internal/v1/organizations/current/counts`, the spaces and tasks the deletion removes.

It does not cut the access during the grace period: organization-service's membership proof
refuses the organization from the scheduling. No other scheduled job of task-service acts for an
organization in a way the owner sees, so the intake forms are the only activity stopped.

## Public entry points

| Entry point                                              | Consumers                                         |
| -------------------------------------------------------- | ------------------------------------------------- |
| `composition/modules/organization-deletion-state.module` | intake, member-lifecycle, notification-visibility |
| `public/deletion/is-organization-deleted`                | intake, member-lifecycle, notification-visibility |
| `public/deletion/is-organization-intake-stopped`         | intake                                            |

- `IsOrganizationDeleted` (`{ organizationId }` to `boolean`) joins the open tenant transaction,
  takes the deletion lock of the organization shared, then reads the tombstone. Every consumer or
  job that writes tenant rows from a fact alone calls it first in its writing transaction and
  drops (acknowledges) the fact of a deleted organization: the member lifecycle (member events
  and transfers), intake (`intake.attachment-verified.v1`) and notification-visibility (the
  delivery authorization request and its decision job). Nothing can then be written after the
  erasure.
- `IsOrganizationIntakeStopped` (`{ organizationId }` to `boolean`) joins the open tenant
  transaction the same way; intake calls it first in every applicant writing transaction, and in
  a short read-committed transaction before an applicant's repeatable-read read, and answers a
  stopped organization as an unknown key (`404 intake-form.not-found`).

The deletion lock is a transaction-scoped advisory lock keyed by
`hashtextextended('organization-deletion:<organization>', 0)`. Every deletion transition (the
three events and the recovery) takes it exclusively before its row. A reader takes it shared,
creates the initial state row when missing and reads the row `FOR SHARE`: in read committed the
read after a wait sees the committed transition; in repeatable read (the notification
transactions), a transition committed after the snapshot fails the insert or the row lock with a
serialization error and the transaction is retried or the event redelivered on a fresh snapshot.
A write therefore either commits before the transition, whose erasure then removes it, or sees
the new state. A row lock alone could not do this for an organization no event reached yet.

The other jobs of the service only change or remove rows that already exist in the organization
(tasks, spaces, grants, trash entries, reservations); the erasure removes their waiting jobs and
ends only when a whole pass finds no row left, so a batch that commits during the erasure is
erased by a later pass and none can write after it.

`OrganizationDeletionStateModule` exports these two providers; it needs no messaging and no
worker, so the offline membership rebuild imports it too.

## Owned tables

- `organization_deletions`, keyed by `organization_id`, with forced row-level security: the
  highest `applied_sequence`, `intake_stopped`, the `deleteAt` of the scheduling that stopped the
  intake with its sequence (`stop_delete_at`, `stop_sequence`, read only while the intake is
  stopped without tombstone and `stop_sequence` equals `applied_sequence`), the terminal fence of a
  final deletion known before its tombstone (`final_deletion_observed`, `final_sequence`), the start
  of the full scan whose pending-deletion export last listed the organization
  (`pending_scan_started_at`), the tombstone `deleted_at` and the end of the erasure `erased_at`
  (the stop, fence and scan columns come from migration `0028`). A tombstone always stops the
  intake and is never removed. The recovery writes it in a system transaction. The partial
  index of the open stops (`organization_deletions_open_stop_index`) is built concurrently by the
  migrator after the migrations.
- `organization_deletion_recovery`, one row without organization: the opaque cursor of the page to
  read in the tombstone export (null for the first page), the start of the full scan in progress
  (`full_scan_started_at`), the step of its reconciliation (`reconciliation_phase`, `pending` or
  `lookup`) with that step's cursor (`reconciliation_cursor`), and the start of the last full scan
  that finished its reconciliation (`last_full_scan_at`).

The erasure also removes the rows of the organization from every other tenant table, listed in
`SqlOrganizationDataEraser.order`, and its waiting jobs from `pgboss.job`. It keeps
`organization_deletions` and `outbox_events` (the relay still publishes pending rows; the kit's
retention removes sent ones). `tests/organization-deletion.int-spec.ts` fails when a table with an
`organization_id` is in neither list.

## API

| Operation                       | Success                                                     |
| ------------------------------- | ----------------------------------------------------------- |
| `getOrganizationCountsInternal` | `200 { spaces, tasks }`, `Cache-Control: private, no-store` |

Internal token: issuer `api-gateway`, actor `user`, organization required. Owner only from the copy
of the memberships: `403 organization.role-forbidden` for another role, `404
organization.not-found` for an actor the copy does not hold. Spaces count when not deleted; tasks
when not in the trash and their list is not deleted, subtasks and archived tasks included. Always
served.

## Events emitted

None. The erasure emits no event per erased item.

## Events consumed

Only while `TASK_ORGANIZATION_DELETION_ENABLED` is `true` (default `false`).

| Event                                | Durable consumer                                | Effect                                                            |
| ------------------------------------ | ----------------------------------------------- | ----------------------------------------------------------------- |
| `organization.deletion-scheduled.v1` | `task-service__organization-deletion-scheduled` | Stops the intake when its sequence is newer, unless fenced        |
| `organization.deletion-cancelled.v1` | `task-service__organization-deletion-cancelled` | Starts the intake again when its sequence is newer, unless fenced |
| `organization.deleted.v1`            | `task-service__organization-deleted`            | Records the tombstone and enqueues the erasure                    |

The NATS grants of the `task` user each consumer needs, in cadenway-ops and `compose.dev.yaml`:
`$JS.API.CONSUMER.CREATE.EVENTS.task-service__<handler>.evt.<event>`,
`$JS.API.CONSUMER.INFO.EVENTS.task-service__<handler>`,
`$JS.API.CONSUMER.MSG.NEXT.EVENTS.task-service__<handler>` and
`$JS.ACK.EVENTS.task-service__<handler>.>`. Redelivery follows the member event consumers: 32
deliveries over about 25 h 43 min, then `dlq.task-service__organization-*`. A dead-lettered final
deletion is still caught by the recovery.

## Invariants

- A scheduling or a cancellation changes the state only when its `deletionSequence` is greater
  than the highest applied; the final deletion wins whatever was applied; after the tombstone
  every deletion event and member event of the organization changes nothing.
- The terminal fence drops every later scheduling and cancellation, whatever its sequence. It is
  not the tombstone: `organization.deleted.v1` and the tombstone export still record the tombstone
  and enqueue the erasure.
- A stop is released only by a lookup answer `active` (no pending deletion) whose sequence is at
  least the applied one, which it records as the cancellation. Absence from the pending-deletion
  export, an error, `404`, `503` or an `unknown` answer never releases it; a stop recorded without
  its `deleteAt` is reconciled like any other.
- Nothing is erased without the tombstone: an erasure job of an organization that is not deleted
  ends at once.
- The erasure removes tasks leaves first (no child, no archive member) and the rows that reference
  a task without cascade in the same transaction; each batch removes at most 500 rows of one table.

## Transactions

- A deletion event runs in the tenant transaction of the deduplicator: the state row is locked
  (`insert ... on conflict do nothing`, then `FOR UPDATE`), the transition applied, and a final
  deletion inserts the `task.erase-organization` job (occurrence key `erase`) in the same commit.
  A final deletion or recovery that finds an unfinished erasure enqueues it again, a no-op while
  the job row is kept.
- `task.erase-organization` runs in the organization context of its job: each batch is its own
  tenant transaction, starting with the waiting, retried, finished and dead-lettered jobs of the
  organization in the other queues (running ones are left to finish). It stops only when a batch
  finds nothing, starts no batch once its signal aborts, then records `erased_at`. A failed batch
  rolls back alone and the retry resumes. A dead letter of
  `task.erase-organization.dead-letter` is requeued as the other queues' dead letters are
  (`deletion-lifecycle` MODULE.md); running it again is harmless.
- `task.recover-deleted-organizations` makes at most 20 remote reads per run (tombstone pages,
  pending-deletion pages, lookups), all outside transactions. It first reads the tombstone export
  from its cursor to the last page, recording each tombstone with its erasure job and the cursor in
  one transaction per page. A daily full scan reads the tombstones from the first page, then
  reconciles the stops ("Reconciliation of the stops" of `asyncapi/organization-service.yaml`):
  step 1 pages the pending-deletion export to `nextCursor: null`, applying each newer scheduling
  and stamping each listed organization with the scan start, in one transaction per page with the
  position; step 2, only after the last page, looks up the stops without tombstone nor fence that
  the scan did not stamp, 100 at a time, and applies each answer in its own transaction to the row
  locked then (`OrganizationDeletion.reconcile`), so an event committed meanwhile wins. A failed
  reconciliation read keeps every stop and the position; the next run reads the tombstones, then
  retries it. A full scan is never restarted for its age: it resumes from its checkpoint until it
  finishes, and the next one, due a day after its start, then starts at once. Each position
  update checks, under the recovery lock, that the stored position is the one the run last saw,
  and fails the run otherwise. Each release, `unknown` answer and deferred reconciliation is logged
  as a warning. Without the origin and signing key of organization-service it reads nothing.

## Decisions

- One module erases every tenant table in plain SQL, instead of one batch operation per owning
  module: the erasure is a wholesale removal of a tenant with no module rule to apply and no event
  to emit, and one ordered list keeps the foreign key order and the coverage check in one place.
- `organization_members` goes last, so the copy of the memberships disappears only once nothing
  else is left; the tombstone then keeps late member events out.
- `stop_delete_at` and `stop_sequence` have no database check tying them to `intake_stopped`: the
  previous version, during a rolling deployment or after a rollback, cancels, schedules again or
  deletes without clearing them, so the mapper reads the deadline only while the intake is stopped
  without tombstone by the scheduling that wrote it.
- Stops the pending-deletion export listed are stamped on their row (`pending_scan_started_at`)
  rather than kept in memory or in a list: a full scan spans runs, and step 2 pages the unstamped
  stops by organization on the partial index of the open stops.
- The terminal fence is recorded on the state row rather than as a tombstone: the `deleted` answer
  carries no final-deletion data, and the tombstone is what triggers the erasure.
- The terminal fence is only safe once no replica of the previous release runs: that release
  ignores it and would apply a late cancellation after a `deleted` lookup answer. No deletion event,
  stop or fence exists before organization-service switches `ORGANIZATION_DELETION_ENABLED`
  on, and it does so only after every consumer runs this release (`docs/development.md`,
  "Organization deletion"); from then on, this release is the minimum rollback target.
- The switch gates the consumers and the recovery only. The counts route, the intake check and the
  erasure worker are always on: without tombstones they change nothing.
