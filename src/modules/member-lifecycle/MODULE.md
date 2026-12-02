# Member lifecycle

## Purpose

Follows the members of each organization for task-service: it consumes `member.joined.v1`,
`member.role-changed.v1` and `member.removed.v1` of organization-service and, for each event, in one
tenant transaction:

- applies it to the copy of the memberships (`ApplyMembershipChange` of organization-members);
- for a removal, enqueues the `task.clean-up-removed-member` job, which runs after the commit: it
  hands the private spaces the former member owned to the owner of the organization
  (`HandOverPrivateSpaces` of spaces), or leaves them awaiting an owner while the copy does not
  hold that owner, then removes their private favorites (`PurgeMemberFavorites` of favorites),
  after a locked membership recheck, then removes their grants of spaces and lists (`RemoveMemberGrants` of spaces),
  then drops their access requests, pending or answered (`DropMemberAccessRequests` of
  access-requests), then
  removes the member from the assignees of every task, closed tasks included
  (`UnassignRemovedMember` of tasks), and clears their explicit watcher overrides
  (`RemoveMemberWatcherOverrides` of tasks), batch after batch (`CleanUpRemovedMember`);
- for a join or a role change that gives the role `owner`, enqueues an owner-handover job on the
  same queue, which runs after the commit: it hands the spaces awaiting an owner to the owner the
  copy holds, batch after batch (`HandOverAwaitingSpaces` of spaces through
  `HandOverAwaitingSpacesToOwner`).

It also consumes `organization.ownership-transferred.v1` and applies it as the two
`member.role-changed.v1` it stands for (`ApplyOwnershipTransfer`): the new owner becomes `owner` and
the previous owner `admin`, each at its `membershipVersion`, both in one tenant transaction with the
owner-handover job of the new owner.

An event of an organization deleted for good (its tombstone, `IsOrganizationDeleted` of
organization-deletion, read under the shared deletion lock of the organization in the transaction
of the event) is dropped: nothing is
applied and no job is enqueued, so the erasure of the organization never sees the copy come back.

It owns no data, no route and no event of its own, and one job queue,
`task.clean-up-removed-member`, with its dead-letter queue (`src/config/job-queues.ts`). A module of its own rather than a part of
organization-members: the spaces, tasks and access-requests modules read the copy, so the copy
cannot call them without a module cycle; this module depends on all of them and none depends on it.

## Public entry points

| Entry point | Consumers |
| ----------- | --------- |
| None        | None      |

## Owned tables

None. The copy belongs to organization-members, the spaces and the grants to spaces, the access
requests to access-requests, the tasks to tasks. The jobs
live in the `pgboss` schema of `@cadenway/nest-jobs`, provisioned by `src/migrate.ts`; their
payload holds the account id and the `traceparent` of the removal, the organization travels in the
envelope of the kit.

## API

None.

## Events emitted

None of its own. The clean-up job appends, through the outboxes of the other modules and in the
transaction of each of its batches, one `space.updated.v1` per private space it hands over
(`changed: ['ownerUserId']`), one `space.access-changed.v1` or `list.access-changed.v1` per grant it
removes, and one `task.updated.v1` per task it changes (`changed: ['assigneeIds']`), all by the
actor `{ type: 'system', id: 'task-service' }`; dropping an access request or a watcher override
emits nothing. A deleted
space or list (a tombstone) and a task in the trash still change (owner, grants, assignees, each
with its next version) but emit nothing: a consumer dropped them at `space.deleted.v1`,
`list.deleted.v1` or `task.trashed.v1`, and their restoration event carries the state after it.
The owner-handover job appends `space.updated.v1` per space awaiting an owner it hands over, in
the transaction of each of its batches, a deleted space excepted. The transaction of a member
event or a transfer appends nothing.

## Events consumed

| Event                                   | Durable consumer                              | Effect                                                                           |
| --------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------- |
| `member.joined.v1`                      | `task-service__project-member-joined`         | Applies the join; an owner gets an owner-handover job                            |
| `member.role-changed.v1`                | `task-service__project-member-role-changed`   | Applies the role change; the same for the role `owner`                           |
| `member.removed.v1`                     | `task-service__project-member-removed`        | Applies the removal and enqueues its clean-up job                                |
| `organization.ownership-transferred.v1` | `task-service__project-ownership-transferred` | Applies both role changes in one transaction and enqueues the owner-handover job |

- One durable pull consumer of `EVENTS` per event, filtered on its `evt.` subject, registered by
  `MemberEventsHandler` for the three member events and by `OwnershipTransferredHandler` for the
  transfer, with the same schedule and the default `deliverPolicy: 'all'`. The names, the filters
  and `service: 'task-service'` of the three member consumers are the ones
  organization-members registered before them, unchanged when the handler moved here: the durable
  consumers on the broker are the same, with their position. Each starts with the default
  `deliverPolicy: 'all'`: the contract (`asyncapi/organization-service.yaml`, "Memberships")
  requires a consumer that keeps a copy to read the whole history the stream holds, and every
  effect is in this database, ordered by version and applied once per event id, so reading again
  is harmless. `'new'` would leave out every member who joined before the first deployment.
- Grants: the `task` NATS user may create, read, pull from and acknowledge on these four
  consumers only, by their exact names and filters
  ([cadenway-ops#30](https://github.com/Cadenway/cadenway-ops/pull/30) for the three member
  consumers, `compose/nats/nats-server.conf`, copied into `compose.dev.yaml`). The transfer
  consumer needs, in cadenway-ops, before the release that adds it:
  `$JS.API.CONSUMER.CREATE.EVENTS.task-service__project-ownership-transferred.evt.organization.ownership-transferred.v1`,
  `$JS.API.CONSUMER.INFO.EVENTS.task-service__project-ownership-transferred`,
  `$JS.API.CONSUMER.MSG.NEXT.EVENTS.task-service__project-ownership-transferred` and
  `$JS.ACK.EVENTS.task-service__project-ownership-transferred.>`. A renamed handler, or one that
  consumes another event, is a new consumer: its grant reaches cadenway-ops and every environment
  before the release that adds it, which otherwise fails at start-up. No second consumer may take
  the same filter.
- One unit: the deduplicator of `OutboxModule` runs each delivery in the tenant transaction of the
  organization of its envelope and records `(consumer, event id)` in `processed_events` there;
  `ApplyMemberEvent` and `ApplyOwnershipTransfer` run in their own `MemberEventUnitOfWork`, which
  joins that transaction, and the copy, the clean-up job of a removal or the owner-handover job of
  a new owner, and the processed id commit together; no outbox row and no space is written there.
  The kit offers no hook to normalize the organization before it opens that transaction (it takes
  the raw `organizationId` of the envelope, and its outbox writer compares spellings), so nothing
  that appends an event runs in it: an organization spelt in upper case commits like any other, and
  the jobs run lower-cased. A transient failure (the database
  unavailable, a lock timeout) rolls the whole unit back, the change of the copy and the job
  included, and the event is redelivered on the schedule below.
- A removal always commits and touches no space, no grant, no access request and no task (decision
  revised by the coordinating session for P3a, then again in PR 2: a revocation must never wait for
  cleanup). It writes the copy and one job row, so its cost does not grow with what the member
  owned; the job does the work afterwards, in batches. Until the job reaches a private space, the
  space stays owned by a person who is no longer a member, so nobody sees it, the owner and the
  admins of the organization included (fail closed). A grant of the ended membership is
  immediately absent from the effective grants, even if its row remains until clean-up.
  Until clean-up reaches a pending access request, the request
  stays in the listing of the people who manage its target, and an approval or a refusal of it
  answers `404 access-request.not-found` (its requester left); until it reaches a task, the task
  still lists the former member
  among its assignees (the MODULE.md of tasks has the note for the contract). An owner of the
  organization
  unknown to the copy (its `member.joined.v1` has not arrived, or the copy is incomplete) is not a
  failure: the job leaves the private spaces of the former member awaiting an owner
  (`spaces.awaiting_owner`), seen by nobody, the former owner included, and logs once the warning
  "A removed member owned private spaces while the owner of the organization is unknown: they
  await an owner." with the job id (no personal data). The `member.joined.v1`,
  `member.role-changed.v1` or `organization.ownership-transferred.v1` that makes someone owner
  enqueues the owner-handover job, which hands them over (`space.updated.v1`,
  `changed: ['ownerUserId']`, actor `system`). Check:
  `organization_members` of that organization has no row with the role `owner` and no
  `removed_at`. Remedy: have organization-service requeue the `member.joined.v1` of the owner
  (`requeueOutboxEvents`).
- Order: the four events travel on four subjects and arrive in any order; the copy applies them
  by the version of the membership. A transfer is applied exactly as two `member.role-changed.v1`
  of their `membershipVersion` would be: an older or equal version changes nothing, a removed
  membership stays removed, and a membership the copy has not seen yet is created with the role of
  the transfer. `ApplyOwnershipTransfer` applies the two in the order of their `memberId`, so two
  transfers of one organization handled at once take the row locks in the same order. Both changes,
  the owner-handover job and the processed id commit together: a refused or failed change rolls
  the other back and the event is redelivered. Two transfers delivered out of order (A to B, then
  B to C, the second first) leave A and C owners until the first arrives; `FindOrganizationOwner`
  then answers no owner, so the job of the second fails its attempt and is retried while the
  spaces keep awaiting, and the job of the first, which settles the copy on C, hands them to C;
  the retried job then finds none left. A re-join protects the account's current resources. The
  grant step can still remove a proven obsolete grant of an ended membership after its locks.
  A resource already cleaned up leaves what the next batch reads.
- Redelivery schedule, shared by the four consumers (decision 3 of the P2b security follow-ups,
  the schedule of the security projections, which the memberships module of identity-service
  documents too): 1 s, 5 s, 30 s, 2 min, 10 min, 30 min, then every hour, 32 deliveries. The 31
  failed deliveries wait 92,556 s, about 25 h 43 min, before the dead letter, against 2 min 36 s for
  the default of the kit: a role change or a removal given up would leave a member with access it
  lost. `memberEventsRedeliveryProvider` binds it to `MEMBER_EVENTS_REDELIVERY`; the kit sets
  `max_deliver` 32 on each durable consumer and refuses at start-up a schedule that would not end
  within half the seven-day retention of `EVENTS`.
- Limits of that schedule, which the kit does not check: a waiting message is among the oldest of
  `EVENTS`, which drops its oldest messages first past its 1 GiB cap, so a removal dropped while it
  waits is lost without a dead letter; each waiting message counts towards the 1,000
  unacknowledged messages of its consumer. A failure that cannot pass by itself (a
  `MembershipMismatchError` of the copy) also waits the whole schedule before its dead letter. The
  kit logs each failed delivery as a warning naming the consumer, and its `errorClass` is a fixed
  category (`Error` for every failure of the modules or of PostgreSQL), so a warning does not tell
  a defect from an outage: warnings that go on once PostgreSQL answers point at a defect of the
  events. The warning carries no organization: the kit writes it outside the context of the event.
- Signals for operators, outside this service: the warnings `event handler failed: will retry` and
  `event handler timed out: will retry` (a `HandlerTimeoutError`: the delivery went past the 25 s
  `handlerTimeoutMs` of the kit and was abandoned and rolled back) of these four consumers; the
  warning `The removal of a member failed.` of this service, once per failed delivery of a removal,
  with the error under `err` (its message and its SQLSTATE) and the `deliveryCount`, which tells a
  lock wait or a statement timeout from another database error; any message on
  `dlq.task-service__project-member-*` or `dlq.task-service__project-ownership-transferred.*`; and, on the broker,
  `num_ack_pending`, `num_redelivered` and `num_pending` of the four durable consumers. No metric
  of this service counts the events waiting. Once the removal committed, its clean-up has the
  signals of its job, below.
- Rollout: a later change of the schedule is rolled out with a deployment that replaces every
  replica: a replica on another limit treats its own last delivery as final.
- After the last delivery the event becomes a dead letter in `EVENTS_DLQ`
  (`dlq.task-service__project-member-<event>.evt.member.<event>.v1`), copied by the dead-letter
  worker of notification-service. Every dead letter of these consumers is an incident: an operator
  reads it, fixes the cause, and has organization-service requeue the event
  (`requeueOutboxEvents`, within the 7 days its outbox keeps sent rows).

**Beyond the retention of the stream.** `EVENTS` keeps 7 days. The durable consumers keep their
position, so the copy falls behind only when this service consumes nothing for longer than that,
or when its database starts after the first member events left the stream: the first deployment in
an environment where organization-service has run for more than 7 days, or a restored database.
An offline rebuild reads Organization's authoritative membership export on stdin and applies
active generations and tombstones with the same lifecycle and version rules as live events. The
command is `node --import @cadenway/nest-common/register dist/infrastructure/maintenance/rebuild-memberships.js`.
Ops passes `--database <candidate>` when restoring Task and keeps the normal runtime stopped
until the candidate can be activated.

The command validates the whole versioned, ordered export and its final count in a private
spool. A read-only comparison rejects any restored membership that Organization cannot confirm
as part of the same history. Each subsequent membership update and its cleanup or owner handover
job commit together. The command has no HTTP listener or broker connection and does not run
workers, so jobs run only after the normal service starts. A failed
cutover discards the candidate; a repeat import into the same candidate is idempotent.

## Invariants

- The durable consumer names, their filters and their schedule never change without a grant in
  cadenway-ops first.
- A removal is applied to the copy before anything that depends on it, in the same transaction.
- A private space passes to the owner of the organization only when its owner is no longer a
  member of the organization; it awaits that owner, seen by nobody, while the copy does not hold
  one.
- A removal of the copy commits whatever the spaces, the grants, the access requests or the tasks
  hold; only a transient failure redelivers it.
- A removal enqueues exactly one clean-up job per membership and version, in its transaction; the
  job hands the private spaces over, removes the former member's favorites and grants, drops their
  access requests, then removes their task assignments and watcher overrides after the commit,
  unless the copy holds them as a member again when a batch runs. Grant removal also runs after
  rejoining, and only removes grants attributable to an ended membership. A join or a role
  change enqueues no clean-up, so a role change retains the grants of the same membership.
- A private space of a former member is seen by nobody until the job hands it over.
- A transfer of ownership applies both of its role changes or neither; it enqueues no clean-up and
  removes nobody, so the previous owner keeps their private spaces, grants and tasks as an admin.
- A join or a role change that gives the role `owner` enqueues exactly one owner-handover job per
  membership and version, a transfer exactly one per transfer, and a clean-up batch that marks
  spaces awaiting an owner one per committed batch, each in its own transaction; the handover never
  runs in the transaction of an event, so its cost or a lock it meets never rolls the role change
  back.
- The owner-handover job hands a space only to the owner the copy holds when its batch runs, and
  only while the copy holds exactly one; otherwise, while a space awaits, the attempt fails and is
  retried.
- The ownership lock: every write of the copy, every handover batch and every clean-up batch of
  private spaces takes the ownership lock of the organization (a transaction advisory lock on
  `task-service:owner:<organization in lower case>`, owned by organization-members) before any row
  lock, and holds it to its commit. A batch reads the owner after the lock and locks the spaces
  after that read, so no join, role change, removal or transfer commits between the read and the
  batch's commit, and the spaces a clean-up batch marks awaiting are committed, with their job,
  before an owner can arrive.

## Transactions

`ApplyMemberEvent` runs in its `MemberEventUnitOfWork`, which joins the tenant transaction the
deduplicator of the kit opened for the organization of the event; `ApplyMembershipChange` joins it
too through its tenant runner (it takes the ownership lock first), and the clean-up or
owner-handover job is inserted through the connection of that transaction. Nothing is committed
unless all of them resolve. `ApplyOwnershipTransfer` runs the same way: its two
`ApplyMembershipChange` calls and the owner-handover job share that one transaction with the
processed id. Each spaces batch of `CleanUpRemovedMember` runs in a `MemberEventUnitOfWork` too,
which `HandOverPrivateSpaces` joins, so a batch that marks spaces awaiting an owner commits with
its owner-handover job.

**Lock order.** Ownership lock, then membership rows (a write of the copy) or spaces (a batch).
No path takes a space or a membership row lock before the ownership lock and then waits for it:
a write of the copy takes the ownership lock before its row lock, a batch before it reads the owner
and before its space locks. A transfer of ownership that arrives while a batch runs waits for the
batch (at most the 5 s `lock_timeout` of `task_app`, then the event is redelivered); a batch that
starts while a transfer is applied waits for its commit and then reads the new owner.

**The owner-handover job.** A row `{ kind: 'owner-handover' }` of `task.clean-up-removed-member`
with an occurrence key that depends on what enqueued it (`OwnerHandoverTrigger`):
`owner:<memberId>:<membership version>` for a join or a role change (the offline rebuild imported
again enqueues nothing new), `owner-transfer:<transferId>` for a transfer (it never shares a key
with a membership version, so the transfer that settles the owner always schedules a job of its
own), and none for a clean-up batch (one job per committed batch). The kit scopes the keys to the
organization. `CleanUpRemovedMemberHandler` runs it in the organization of its envelope,
lower-cased, through `HandOverAwaitingSpacesToOwner`: batches of at most 100 spaces awaiting an
owner, each in its own tenant transaction (`HandOverAwaitingSpaces`), until `none-left`, checking
the signal of the attempt before each batch. A batch that finds spaces awaiting while the copy
holds no single owner (`owner-unknown`) fails the attempt with `OwnerUnresolvedError`; a failed
batch (a lock or statement timeout) fails it with its error. Either keeps the batches before it,
and pg-boss retries the job on the schedule of the queue (8 retries with backoff from 10 s, capped
at 30 min), then keeps a dead letter, which leaves the spaces awaiting (seen by nobody) and never
touches the copy: the next event that settles the owner, or the next clean-up batch that marks a
space awaiting, enqueues a fresh job. A completed job logs `owner handover job handled` with the
job id, the attempt, the outcome (`completed`), `spacesHandedOver` and `batches`. Remedy for a
dead letter: the replay SQL below, with the job name of the dead letter.

**The clean-up job.** `ApplyMemberEvent` inserts one row of `task.clean-up-removed-member`
(`JobsRemovedMemberCleanUpQueue`), so the job exists if and only if the copy and the processed id
commit with it, and a worker cannot see it before. Its occurrence key is `<memberId>:<membership
version after the removal>`, scoped by the kit to the organization of the transaction: a removal
delivered again, or requeued by organization-service while the job row is kept (7 days after it
finished), enqueues nothing; the removal of a later membership of the same account is a new
occurrence. The kit scopes the key to the organization as the envelope spelled it, so the same
removal requeued with another spelling of the organization would enqueue a second job, which finds
nothing left to do. The payload carries the removed `memberId` and the delivery's
`traceparent`. Older jobs omit `memberId`; they can still delete grants with a proven tombstone.

`CleanUpRemovedMemberHandler` runs each job in the organization context of its envelope,
lower-cased (`runJobInOrganization` of `src/app.module.ts`), inside a `process
task.clean-up-removed-member` span whose parent is the delivery of the removal, so the rows the job
appends carry the `traceparent` of that trace. It validates the ids with the pattern of the tenant
runner of the kit (any 8-4-4-4-12 hexadecimal id, in either case). `CleanUpRemovedMember` then
loops within the attempt, each batch in its own tenant transaction:

1. `HandOverPrivateSpaces` (spaces): up to 100 private spaces, until a batch finds none;
2. `PurgeMemberFavorites` (favorites): removes the bounded private collection after a locked
   membership recheck, in a tenant transaction, and emits no event;
3. `RemoveMemberGrants` (spaces): up to 100 obsolete grants, space grants first and list grants
   second, each with its `space.access-changed.v1` or `list.access-changed.v1`. The job retains
   grants given to the new membership. An old unbound grant is physically removed only when a
   tombstone is known and the account has no active membership;
4. `DropMemberAccessRequests` (access-requests): up to 500 access requests of the account,
   pending or answered (the answered ones carry the free text the person wrote), and its attempts,
   without event, until a batch finds none;
5. `UnassignRemovedMember` (tasks): up to 500 tasks after the last task id of the previous batch,
   until a batch finds none;
6. `RemoveMemberWatcherOverrides` (tasks): up to 500 overrides after the last task id of the
   previous batch, until a batch finds none. Its task locks serialize against watcher writes and
   purge. It reads membership after the locks, then deletes only the former account's overrides.

It stops only on an empty batch, never on a short one. Once the account is a member again, only
the obsolete grant batches remain eligible to run. It starts no batch once the signal of its attempt aborted (the 15-minute
expiration of the queue, or a shutdown past the 8 s `shutdownTimeoutMs` of the runtime, under the
10 s default grace period of Docker: a batch takes about a second, and the handler stops at a batch
boundary). A failed batch (the database, a lock or statement timeout) rolls back alone: the batches
before it stay committed, the attempt fails with a `CleanUpStepError` that names the step
(`spaces`, `favorites`, `grants`, `requests`, `tasks` or `watchers`) and the batches committed before it, the error of the
batch as its `cause`, and pg-boss retries the job 8 times with backoff from
10 s, capped at 30 min (the last attempt starts 42 to 72 minutes after the first failure when the
attempts fail fast). A retry starts again from the data each step still needs to clean up, so
nothing is written twice. A permanent error (a malformed
job, a defect) costs that whole schedule before its dead letter. After the last attempt the job
becomes a dead letter of `task.clean-up-removed-member.dead-letter`, kept 14 days. The spaces module
documents the cost of a space batch and of a grant batch, the access-requests module the four
statements of a request batch, the tasks module the nine statements of a task batch.

The runtime of the jobs keeps a pool of 2 connections of its own beside the 5 of the application
pool: 7 connections per replica.

**Signals for operators.** The kit logs each failed attempt once (`JobsService`, a warning while it
will be retried, an error on the last attempt, naming the dead-letter queue), with the job id, the
queue, the attempt and the error, never the payload; the message of the error says which step
failed and what the attempt had committed ("grants batch failed after 2 committed batches:
canceling statement due to lock timeout (SQLSTATE 55P03)"); a database error is described by its
PostgreSQL message and SQLSTATE only, never with the SQL text or its parameters (a data exception,
class 22, by its SQLSTATE alone); the kit's own log redaction may print "Database operation failed."
for it instead. The handler logs nothing more. The span
`process task.clean-up-removed-member` of the attempt records the exception and, for a failed
batch, the attributes `cleanup.step` and `cleanup.batches`. A crashed attempt is retried silently
after its expiration. The dead-letter watch logs an error with the count of retained dead letters every
60 s while the queue holds one, once per replica (each replica sees the same stock). A finished job
logs `removed member clean-up job handled` (`CleanUpRemovedMemberHandler`) with the job id, the
attempt, the outcome (`completed` or `member-again`), the numbers of spaces handed over and left
awaiting (`spacesHandedOver`, `spacesAwaitingOwner`), of grants removed (`grantsRemoved`), of
access requests dropped (`requestsDropped`), of tasks changed (`tasksUnassigned`), of watcher
overrides removed (`watcherOverridesRemoved`) and of batches
committed (`batches`, those that found something to process; the closing call of each step is not
counted), no account. Not covered:

- readiness does not cover the job runtime: a replica whose worker stopped polling stays ready;
- no metric counts the waiting jobs or the attempts that run long;
- a job that never started (no replica with the worker ran for 14 days, `retentionSeconds`) is
  deleted without a dead letter;
- start-up fails with `JobsNotProvisionedError` while the `pgboss` schema, a grant or the queue is
  missing: remedy, run the migration container (`node dist/migrate.js`), which provisions them;
- rollback: the release before PR 2 has no worker for this queue, so an enqueued job waits; it is
  deleted after 14 days unless a release with the worker returns, and then the former member stays
  owner of their private spaces (seen by nobody) and assigned to their tasks. Check: the query of
  rows of `task_assignees` for the account below. A rollback to a release before P3b-1 runs the two
  steps of that release only: the grants and the pending access requests of a member removed
  meanwhile stay (they give the former member nothing, the copy answers them `404`), and the job of
  that removal completed, so only the reconciliation below, which does not exist yet, would remove
  them. Check: the counts of `space_grants`, `list_grants` and pending `access_requests` below.

**What an operator does with a dead letter.** Every dead letter is an incident; it can leave a
removed member owner of private spaces nobody sees, listed among the grants of spaces and lists,
with pending access requests, and assigned to tasks for good. As the migrator
role, which owns the `pgboss` schema (checked against pg-boss 12.38 and the schema of
`tests/tasks.int-spec.ts`, which runs these statements):

1. Read the dead letters, their error and what they concern:

   ```sql
   select id, source_id, created_on, source_retry_count, source_output,
          data ->> 'organizationId' as organization_id,
          data -> 'payload' ->> 'userId' as user_id
     from pgboss.job
    where name = 'task.clean-up-removed-member.dead-letter'
    order by created_on;
   ```

   Check what is left, as the migrator role with `select set_config('app.system_access', 'on',
true)` in the same transaction, while `organization_members` holds no active membership of the
   account (`removed_at is null`):

   ```sql
   select count(*) from spaces
    where organization_id = $1 and visibility = 'private' and owner_user_id = $2
      and not awaiting_owner;
   select count(*) from space_grants where organization_id = $1 and user_id = $2;
   select count(*) from list_grants where organization_id = $1 and user_id = $2;
   select count(*) from access_requests
    where organization_id = $1 and requester_user_id = $2 and state = 'pending';
   select count(*) from task_assignees where organization_id = $1 and user_id = $2;
   ```

2. Fix the cause, then replay. While the failed original is kept (7 days after its last attempt,
   `deleteAfterSeconds`), give it one more attempt, as `retry()` of pg-boss does:

   ```sql
   update pgboss.job
      set state = 'retry', retry_limit = retry_limit + 1, completed_on = null,
          start_after = pgboss.job_now(), keep_until = pgboss.job_now() + interval '14 days'
    where name = 'task.clean-up-removed-member' and id = $source_id and state = 'failed';
   ```

   Once the original is gone, enqueue the same envelope again under its occurrence id, with the
   settings of the queue:

   ```sql
   insert into pgboss.job (id, name, data, policy, retry_limit, retry_delay, retry_backoff,
          retry_delay_max, expire_seconds, deletion_seconds, keep_until, dead_letter)
   select d.source_id, q.name, d.data, q.policy, q.retry_limit, q.retry_delay, q.retry_backoff,
          q.retry_delay_max, q.expire_seconds, q.deletion_seconds,
          pgboss.job_now() + q.retention_seconds * interval '1 second', q.dead_letter
     from pgboss.job d join pgboss.queue q on q.name = 'task.clean-up-removed-member'
    where d.name = 'task.clean-up-removed-member.dead-letter' and d.id = $dead_letter_id
   on conflict do nothing;
   ```

   It inserts nothing while the original is kept: use the update then. The job is idempotent and
   resumes from what is left; a requeued `member.removed.v1` does not help, since the deduplicator
   skips its event id and, while the job row is kept, its occurrence key does too.

3. Once the job completed, delete the dead letter, so that the watch stops reporting it:

   ```sql
   delete from pgboss.job
    where name = 'task.clean-up-removed-member.dead-letter' and id = $dead_letter_id;
   ```

A reconciliation job that finds former members still owning private spaces, holding grants, with
pending access requests or assigned to tasks does not exist yet (follow-up of PR 2); until then the
procedure above is the only remedy.

**An organization id in upper case.** The contract accepts a UUID in either case, and the kit
builds the context of an event, its deduplicator transaction and the envelope of a job from the raw
envelope value, with no hook to normalize it first, and its outbox writer refuses an event whose
organization is spelt otherwise than the transaction. No member event and no transfer appends an
event in that transaction: each writes the copy and enqueues a job, and the job runs lower-cased
(`runJobInOrganization`) and appends its events there. So a removal, a join, a role change or a
transfer in upper case commits on its first delivery, whatever the spaces awaiting an owner
(`tests/organization-members.int-spec.ts`). Before the owner handover moved to the job, a join, a
role change or a transfer in upper case that made someone owner while spaces awaited one failed
at every delivery.

## Decisions

- The handler moved here from organization-members in P3a (PR 1 of the spaces), with its names,
  filters and schedule unchanged, so that the effects of a member event on other modules are
  orchestrated without a module cycle.
- `ApplyMemberEvent` owns its transaction through `MemberEventUnitOfWork` (the tenant runner), so
  that a caller other than the handler, a rebuild for example, keeps the copy and its effects in
  one transaction too.
- A batch of the handover locks the private spaces of the former member first and asks for the
  owner of the organization only when there is one to hand over: the job never waits for an owner
  it does not need.
- The clean-up after a removed member is a job of this module enqueued in the transaction of the
  removal (decision of the coordinating session for PR 2 of P3a, one code path, revised again in
  PR 2): the removal commits the copy and the job, nothing else, and the job hands the private
  spaces over, then unassigns the tasks, in bounded batches. The job orchestrates two modules, so it
  belongs to the orchestrator; the spaces and tasks modules expose one batch per call and own no
  queue. The first version of PR 2 unassigned inline in batches of 500, which bounded "a removal
  always commits" by the 25 s handler budget of the kit; the second one kept the handover inline,
  unbounded (one update and one outbox append per private space), and owned the job in tasks.
- The occurrence key is the membership and its version, not the account and the version: versions
  count per membership, so two successive memberships of one account can both end at version 2.
- The spaces come first: a private space of a former member is seen by nobody until it is handed
  over, while a task still assigned to them stays visible to the others, so the spaces are the
  longer harm.
- P3b-1 PR 1 adds two steps between the spaces and the tasks, each a batch operation of its owner
  (decision 3 of P3b-1: "Removing a member from the organization removes their grants, in the
  member clean-up job, bounded batches"; the contract drops their pending requests too): the grants
  (`RemoveMemberGrants` of spaces, 100 per batch), then the access requests and their attempts
  (`DropMemberAccessRequests` of access-requests, 500 per batch). The answered requests go with the
  pending ones, in the same batches, since each carries the free text the person wrote (privacy).
  The grants come before the requests and the tasks: they are shown in the share dialog and carried
  by the `…access-changed.v1` events the projections of the other services keep, while a pending
  request only waits for an answer and an assignment only names the person. The output and the
  log line report `grantsRemoved` and `requestsDropped`. A re-join preserves prior ownership
  and assignments. An ended membership cannot give its grants to the new membership.
- A failed batch rejects with `CleanUpStepError` (step, batches committed, cause), an application
  error free of the framework, so that the one log line of the kit and the span of the attempt say
  where the job stopped; the handler adds no log of its own.
- The first version of PR 1 rolled the removal back while the owner of the organization was
  unknown, so the removed member stayed a member for up to about 25 h 43 min; the coordinating
  session revised it: the removal commits and the spaces fail closed, awaiting an owner. Decision
  revised again by the coordinating session in PR 2: the removal no longer hands over at all, the
  clean-up job does, and the spaces it has not reached yet fail closed too.
- `organization.ownership-transferred.v1` has a handler and a use case of its own
  (`OwnershipTransferredHandler`, `ApplyOwnershipTransfer`) rather than a fourth kind of
  `ApplyMemberEvent`: it changes two memberships and never enqueues a clean-up job. Its consumer
  shares the member consumers' schedule: a transfer given up would leave the previous owner with
  the rights of an owner. It was added before organization-service enables transfers (rollout of
  the contract), so no copy of the roles misses one.
- The handover of the spaces awaiting an owner moved out of the transaction of the event into the
  owner-handover job (review of PR #69), for joins, role changes and transfers alike: inline, it
  locked and updated every awaiting space in the transaction of the role change, so a large or
  contended handover could exceed the 25 s handler budget, retry the event and end as a dead
  letter that left the copy with the previous owner; and its outbox rows failed every delivery of
  an event that spelt the organization in upper case. The job existed for the offline rebuild
  already; it now runs in bounded batches.
- With two active owners in the copy, the safe answer is none: `FindOrganizationOwner` answers
  `null` rather than the earliest or the highest version, so a space is never handed to a stale
  owner for good. The event that settles the copy enqueues the handover that finds one owner; the
  last transfer of a chain always arrives, since it is the one that demotes the stale owner.
- One ownership lock per organization (review round 2 of PR #69), rather than row locks on the
  owner's membership: the owner can change through two rows (a transfer) or appear through a row
  that does not exist yet (a join), which a row lock cannot cover. A job whose owner is unresolved
  while spaces await fails and is retried instead of completing, and each transfer and each
  clean-up batch that marks spaces awaiting enqueues a job of its own, so a later convergence is
  never deduplicated against a finished job.
- `tests/organization-members.int-spec.ts` proves the copy and the broker grants on real
  PostgreSQL and NATS, and the transfer: applied once, a redelivery that changes nothing, an older
  version skipped, a removed previous owner kept removed, unseen memberships created, a refused
  membership that rolls back the other change, a transfer and an owner join spelt in upper case
  that commit on their first delivery and hand the awaiting space over, two transfers in reverse
  order whose job retries until the space goes to the last owner only, a lock on the awaiting
  space that retries the job and leaves the transfer committed, a transfer that waits for a batch
  in progress (the space goes to the owner the batch read), a batch that waits for a transfer in
  progress (the space goes to the new owner), and a clean-up batch that leaves a space awaiting
  with a job of its own, retried with its limit of 8 while no owner is known, then handing the
  space over once one joins; `tests/spaces.int-spec.ts` proves that the removal commits with the copy and
  the job only, that the private spaces are seen by nobody, the owner and the admin included,
  while the job is held, then pass to the owner with `space.updated.v1` by the system, that they
  await an owner the copy does not hold and pass to the later owner, that a re-join keeps them, and
  that a lock fails the batch of the job and not the removal. `tests/tasks.int-spec.ts` proves the
  unassignment by the job, a redelivered removal that enqueues nothing, a re-join that stops the
  job and keeps the space and the tasks, a removal in upper case, the trace of the job and the
  dead-letter SQL above. A dead letter reached through the whole retry schedule is not provoked
  (about an hour); it is seeded by SQL. `member-events-handler.provider.spec.ts` pins the
  production schedule and the four handler names. `tests/access.int-spec.ts` proves that the job
  removes the grants of a former member in batches, each with its access event by the system,
  drops their requests and attempts and unassigns their tasks, that a lock timeout fails one batch
  and not the removal, and that a re-join cannot reuse grants of the ended membership. The
  order of the steps, the stops and the
  `CleanUpStepError` of a failed batch are proven by the unit specs of `CleanUpRemovedMember` and
  of its handler; the batches and stops of the owner handover by the unit spec of
  `HandOverAwaitingSpacesToOwner`.
