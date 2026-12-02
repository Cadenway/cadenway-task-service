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
- the recovery of missed deletions from `GET /internal/v1/deleted-organizations` of
  organization-service;
- `GET /internal/v1/organizations/current/counts`, the spaces and tasks the deletion removes.

It does not cut the access during the grace period: organization-service's membership proof
refuses the organization from the scheduling. No other scheduled job of task-service acts for an
organization in a way the owner sees, so the intake forms are the only activity stopped.

## Public entry points

| Entry point                                              | Consumers                |
| -------------------------------------------------------- | ------------------------ |
| `composition/modules/organization-deletion-state.module` | intake, member-lifecycle |
| `public/deletion/is-organization-deleted`                | member-lifecycle         |
| `public/deletion/is-organization-intake-stopped`         | intake                   |

- `IsOrganizationDeleted` (`{ organizationId }` to `boolean`) joins the open tenant transaction,
  takes the deletion lock of the organization shared, then reads the tombstone: the member
  lifecycle drops a member event or a transfer of a deleted organization, so the erasure never
  sees the copy of the memberships come back.
- `IsOrganizationIntakeStopped` (`{ organizationId }` to `boolean`) joins the open tenant
  transaction the same way; intake calls it first in every applicant transaction (the one that
  writes the submission or the attachment decision) and answers a stopped organization as an
  unknown key (`404 intake-form.not-found`).

The deletion lock is a transaction-scoped advisory lock keyed by
`hashtextextended('organization-deletion:<organization>', 0)`. Every deletion transition (the
three events and the recovery) takes it exclusively before its row; the readers above take it
shared before their read, in read committed, so a write either commits before the transition,
whose erasure then removes it, or waits for it and reads the new state. A row lock could not do
this for an organization no event reached yet, which has no row.

`OrganizationDeletionStateModule` exports these two providers; it needs no messaging and no
worker, so the offline membership rebuild imports it too.

## Owned tables

- `organization_deletions`, keyed by `organization_id`, with forced row-level security: the
  highest `applied_sequence`, `intake_stopped`, the tombstone `deleted_at` and the end of the
  erasure `erased_at`. A tombstone always stops the intake and is never removed. The recovery
  writes it in a system transaction.
- `organization_deletion_recovery`, one row without organization: the opaque cursor of the next
  page of the tombstone export.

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

| Event                                | Durable consumer                                | Effect                                             |
| ------------------------------------ | ----------------------------------------------- | -------------------------------------------------- |
| `organization.deletion-scheduled.v1` | `task-service__organization-deletion-scheduled` | Stops the intake when its sequence is newer        |
| `organization.deletion-cancelled.v1` | `task-service__organization-deletion-cancelled` | Starts the intake again when its sequence is newer |
| `organization.deleted.v1`            | `task-service__organization-deleted`            | Records the tombstone and enqueues the erasure     |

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
- `task.recover-deleted-organizations`, every ten minutes in UTC while enabled, reads the stored
  cursor, fetches up to 20 pages of 100 tombstones outside any transaction with the system actor
  `task-service`, and records each page in one system transaction (tombstone, erasure job, then
  the cursor of the next page). The last page ends with `nextCursor: null`, so the next run reads
  it again from the stored cursor, harmlessly. Without the origin and the signing key of
  organization-service it reads nothing.

## Decisions

- One module erases every tenant table in plain SQL, instead of one batch operation per owning
  module: the erasure is a wholesale removal of a tenant with no module rule to apply and no event
  to emit, and one ordered list keeps the foreign key order and the coverage check in one place.
- `organization_members` goes last, so the copy of the memberships disappears only once nothing
  else is left; the tombstone then keeps late member events out.
- The switch gates the consumers and the recovery only. The counts route, the intake check and the
  erasure worker are always on: without tombstones they change nothing.
