import type { Import } from '../../../../../domain/aggregates/import/import.aggregate.js';
import { planImport } from '../../../../../domain/policies/mapping/import-plan.policy.js';
import { readSource } from '../../../../../domain/policies/parsing/source-reading.policy.js';
import type { ImportFailureCode } from '../../../../../domain/value-objects/import/import-failure-code.value-object.js';
import type { ImportPlan } from '../../../../../domain/value-objects/import/import-plan.value-object.js';
import type { ImportResult } from '../../../../../domain/value-objects/import/import-result.value-object.js';
import type { ReportEntry } from '../../../../../domain/value-objects/import/report-entry.value-object.js';
import type { SourceDocument } from '../../../../../domain/value-objects/import/source-document.value-object.js';
import { ImportWriteFailure } from '../../../../models/imports/import-write-failure.model.js';
import type { ImportsStore } from '../../../../models/imports/imports-store.model.js';
import type { ImportMembers } from '../../../../ports/outbound/members/imports/import-members.port.js';
import type { ImportSpaces } from '../../../../ports/outbound/spaces/imports/import-spaces.port.js';
import type { ImportSourceStorage } from '../../../../ports/outbound/storage/imports/import-source-storage.port.js';
import type { ImportsUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import type { ImportWriter } from '../../../../ports/outbound/writing/imports/import-writer.port.js';
import { ImportLifecycle } from '../../../../services/imports/import-lifecycle.service.js';
import type { RunImportInput } from './run-import.input.js';

/** Issues a completed import shows at most; the report lists every one. */
const MAX_RESULT_ISSUES: number = 50;

/** The roles of the accounts an import may assign ("People": members other than guests). */
const ASSIGNABLE: ReadonlySet<string> = new Set(['owner', 'admin', 'member']);

/**
 * Class RunImport
 *
 * @description
 * The run job of a started import (steps 6 and 7 of "Flow", `openapi/public/imports.yaml`). A
 * first transaction moves `queued` to `running`; the file is then read from Storage again,
 * outside any transaction, and prepared in memory; then one tenant transaction writes
 * everything or nothing:
 *
 * 1. the import locked `FOR UPDATE` and still `running` (a cancellation committed first stops the
 *    run; one that comes later waits for this transaction and finds the import ended);
 * 2. the importer still a member other than a guest with `edit` on the space, the space held
 *    `FOR SHARE` (`space-unavailable` otherwise), and its statuses read again;
 * 3. the membership of every mapped account read again and locked (`membership-unavailable`
 *    when it cannot be read): an account no longer eligible is not assigned;
 * 4. the plan (`planImport`), then the lists, the tasks, their comments and activity through the
 *    owning modules, the report rows, and the import `completed` with its result; the deletion
 *    of the file is enqueued with it.
 *
 * A write failure rolls everything back and fails the import with its code; Storage missing the
 * file fails it with `file-missing`; any other error is retried, and fails the import with
 * `internal-error` on the last attempt, a failing database included; when even that failure cannot
 * be written, the job ends as a dead letter and `ReconcileImports` settles the import once its
 * deadline passed.
 */
export class RunImport {
  // #region Properties
  /** Settles and stores imports. */
  private readonly lifecycle = new ImportLifecycle();
  // #endregion

  // #region Constructor
  /** Binds the transaction, Storage, the membership copy, the spaces and the writers. */
  public constructor(
    private readonly work: ImportsUnitOfWork,
    private readonly storage: ImportSourceStorage,
    private readonly members: ImportMembers,
    private readonly spaces: ImportSpaces,
    private readonly writer: ImportWriter,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Runs the import.
   *
   * @throws {Error} When something unexpected fails before the last attempt: the job retries.
   */
  public async execute(input: RunImportInput): Promise<void> {
    try {
      const running = await this.begin(input);
      if (running === null) return;
      const content = await this.storage.read(input.organizationId, running.uploadId, input.signal);
      if (content.kind === 'missing') {
        await this.fail(input, 'file-missing');
        return;
      }
      const reading = readSource(content.bytes, {
        source: running.source,
        fileName: running.fileName,
        timeZone: running.timeZone,
        dateOrder: running.dateOrder,
        columnFields: running.columnFields,
      });
      if (reading.kind === 'failed') {
        await this.fail(input, reading.failure);
        return;
      }
      await this.recordPrepared(input);
      input.signal?.throwIfAborted();
      await this.work.run((store) => this.write(store, input, reading.document));
    } catch (error: unknown) {
      if (error instanceof ImportWriteFailure) {
        await this.fail(input, error.code);
        return;
      }
      if (!input.lastAttempt) throw error;
      await this.fail(input, 'internal-error');
    }
  }

  /** Moves a queued import to `running`; returns its state, or `null` when it is not running. */
  private async begin(input: RunImportInput): Promise<Import['snapshot'] | null> {
    return this.work.run(async (store): Promise<Import['snapshot'] | null> => {
      const found = await store.imports.find(input.organizationId, input.importId, true);
      if (found === null) return null;
      const now = await store.clock.now();
      const settled = await this.lifecycle.settle(store, found, now);
      if (settled.snapshot.status !== 'queued' && settled.snapshot.status !== 'running')
        return null;
      const running = settled.beginRun(now);
      await this.lifecycle.persist(store, settled, running);
      return running.snapshot;
    });
  }

  /** Shows every task prepared before the write begins (`ImportProgress`). */
  private async recordPrepared(input: RunImportInput): Promise<void> {
    await this.work.run(async (store): Promise<void> => {
      const found = await store.imports.find(input.organizationId, input.importId, true);
      const progress = found?.snapshot.progress ?? null;
      if (found?.snapshot.status !== 'running' || progress === null) return;
      await this.lifecycle.persist(
        store,
        found,
        found.prepared(progress.total, await store.clock.now()),
      );
    });
  }

  /** The write transaction of the run. */
  private async write(
    store: ImportsStore,
    input: RunImportInput,
    document: SourceDocument,
  ): Promise<void> {
    const found = await store.imports.find(input.organizationId, input.importId, true);
    if (found === null) return;
    const now = await store.clock.now();
    const current = await this.lifecycle.settle(store, found, now);
    const state = current.snapshot;
    if (state.status !== 'running' || state.analysis === null || state.mapping === null) return;
    const { organizationId, createdBy: actorUserId, spaceId } = state;

    const role = await this.members.roleOf(organizationId, actorUserId, true);
    if (role === null || role === 'guest') throw new ImportWriteFailure('space-unavailable');
    const space = await this.spaces.resolve(
      organizationId,
      { userId: actorUserId, role },
      spaceId,
      true,
    );
    if (space.outcome === 'unseen' || space.role !== 'edit') {
      throw new ImportWriteFailure('space-unavailable');
    }
    const accounts = [
      ...new Set(state.mapping.memberMapping.map((entry) => entry.userId.toLowerCase())),
    ];
    const roles = await this.members.rolesOf(organizationId, accounts);
    if (roles === null) throw new ImportWriteFailure('membership-unavailable');
    const plan = planImport(document, state.analysis, state.mapping, {
      source: state.source,
      statuses: space.statuses,
      eligibleUserIds: new Set(
        accounts.filter((userId) => ASSIGNABLE.has(roles.get(userId) ?? '')),
      ),
    });

    const lists: { readonly listId: string; readonly name: string }[] = [];
    for (const list of plan.lists) {
      const created = await this.writer.createList({
        organizationId,
        actorUserId,
        spaceId,
        name: list.name,
        importId: state.id,
      });
      if (created === null) throw new ImportWriteFailure('space-unavailable');
      lists.push(created);
    }
    const tasks = await this.writer.createTasks({
      organizationId,
      actorUserId,
      importId: state.id,
      spaceId,
      statuses: space.statuses,
      tasks: plan.tasks.map((task) => {
        const list = lists[task.listIndex];
        if (list === undefined) throw new Error(`The plan of ${state.id} names a missing list.`);
        return { ...task, listId: list.listId };
      }),
    });
    const commentsCreated = await this.writer.createComments({
      organizationId,
      actorUserId,
      comments: plan.tasks.flatMap((task, index) => {
        const created = tasks[index];
        return created === undefined
          ? []
          : task.comments.map((body) => ({ taskId: created.taskId, listId: created.listId, body }));
      }),
    });
    const entries: ReportEntry[] = plan.report.map((row) => ({
      sourceRef: row.sourceRef,
      line: row.line,
      outcome: row.outcome,
      code: row.code,
      taskKey: row.taskIndex === null ? null : (tasks[row.taskIndex]?.key ?? null),
    }));
    await store.imports.insertReport(organizationId, state.id, entries);
    const next = current.complete(this.resultOf(plan, lists, entries, commentsCreated), now);
    await this.lifecycle.persist(store, current, next);
  }

  /** What the import wrote, its first 50 issues skipped first. */
  private resultOf(
    plan: ImportPlan,
    lists: readonly { readonly listId: string; readonly name: string }[],
    entries: readonly ReportEntry[],
    commentsCreated: number,
  ): ImportResult {
    const issues = [
      ...entries.filter((entry) => entry.outcome === 'skipped'),
      ...entries.filter((entry) => entry.outcome === 'adjusted'),
    ];
    return {
      lists,
      tasksCreated: plan.tasks.filter((task) => task.parentIndex === null).length,
      subtasksCreated: plan.tasks.filter((task) => task.parentIndex !== null).length,
      commentsCreated,
      checklistItemsCreated: plan.tasks.reduce((sum, task) => sum + task.checklist.length, 0),
      skippedCount: plan.skippedCount,
      adjustedCount: plan.adjustedCount,
      issues: issues.slice(0, MAX_RESULT_ISSUES),
      issuesOmitted: Math.max(0, issues.length - MAX_RESULT_ISSUES),
    };
  }

  /** Fails the import with nothing written, unless it already ended. */
  private async fail(input: RunImportInput, failure: ImportFailureCode): Promise<void> {
    await this.work.run(async (store): Promise<void> => {
      const found = await store.imports.find(input.organizationId, input.importId, true);
      if (found === null) return;
      const now = await store.clock.now();
      const settled = await this.lifecycle.settle(store, found, now);
      await this.lifecycle.persist(store, settled, settled.fail(failure, now));
    });
  }
  // #endregion
}
