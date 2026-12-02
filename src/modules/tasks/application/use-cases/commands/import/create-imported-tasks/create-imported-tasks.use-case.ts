import { ActivityEntry } from '../../../../../domain/aggregates/activity/activity-entry.aggregate.js';
import { Task } from '../../../../../domain/aggregates/task/task.aggregate.js';
import type { AssigneeCandidate } from '../../../../../domain/value-objects/member/assignee-candidate.value-object.js';
import type { ImportedChecklistItem } from '../../../../../domain/value-objects/task/imported-checklist-item.value-object.js';
import type { TaskActor } from '../../../../../domain/value-objects/task/task-actor.value-object.js';
import type { TaskDraft } from '../../../../../domain/value-objects/task/task-draft.value-object.js';
import { TaskKey } from '../../../../../domain/value-objects/task/task-key.value-object.js';
import type { TasksStore } from '../../../../models/transactions/tasks-store.model.js';
import type { MemberDirectory } from '../../../../ports/outbound/members/membership/member-directory.port.js';
import type { SpaceDirectory } from '../../../../ports/outbound/spaces/space/space-directory.port.js';
import type { TasksUnitOfWork } from '../../../../ports/outbound/transactions/task/tasks-unit-of-work.port.js';
import { AssigneeChecker } from '../../../../services/member/assignee-checker.service.js';
import type { CreateImportedTasksInput } from './create-imported-tasks.input.js';
import type { CreateImportedTasksOutput } from './create-imported-tasks.output.js';

/** Tasks per insert statement: about 25 parameters each, far below PostgreSQL's 65,535. */
const TASK_BATCH: number = 500;

/** Activity entries per insert statement. */
const ACTIVITY_BATCH: number = 1_000;

/**
 * Class CreateImportedTasks
 *
 * @description
 * Creates the tasks of an import in the caller's tenant transaction, the import's write
 * ("What is written" and "Facts" of `openapi/public/imports.yaml`). Every task goes through
 * `Task.create`, so the rules of an ordinary creation hold: the statuses the space uses, the
 * cancel reason, the dates, the assignees (their memberships read again and locked here, in
 * account order), three levels and 25 direct subtasks. The keys of the space are allocated once,
 * in input order, so each parent takes its key before its subtasks; the tasks are inserted level
 * by level, 500 per statement, since a subtask names the id of its stored parent. Each task gets
 * its `create` activity entry by the person who started the import, its checklist with the ticks
 * of the source, and `task.created.v1` with `importId`, without any `task.assigned.v1`. Nothing
 * here records the first-task marker of the onboarding checklist.
 */
export class CreateImportedTasks {
  // #region Properties
  /** Reads and locks the memberships of the assignees. */
  private readonly assignees: AssigneeChecker;
  // #endregion

  // #region Constructor
  /** Binds the transaction, the membership copy and the spaces module. */
  public constructor(
    private readonly work: TasksUnitOfWork,
    members: MemberDirectory,
    private readonly spaces: Pick<SpaceDirectory, 'allocateKeys'>,
  ) {
    this.assignees = new AssigneeChecker(members);
  }
  // #endregion

  // #region Methods
  /**
   * Creates every task and appends their facts.
   *
   * @throws {Error} When a task names a later parent, a defect of the caller.
   * @throws {DomainError} When a task breaks a rule of a creation the caller should have bounded.
   */
  public async execute(input: CreateImportedTasksInput): Promise<CreateImportedTasksOutput> {
    if (input.tasks.length === 0) return { tasks: [] };
    return this.work.run(async (store: TasksStore): Promise<CreateImportedTasksOutput> => {
      const { organizationId } = input;
      const creator: TaskActor = { type: 'user', id: input.actorUserId };
      const now: Date = await store.clock.now();
      const accounts = [...new Set(input.tasks.flatMap((task) => task.assigneeIds))];
      const roles = new Map<string, AssigneeCandidate>(
        (await this.assignees.candidates(organizationId, accounts, true)).map((candidate) => [
          candidate.userId,
          candidate,
        ]),
      );
      const keys = await this.spaces.allocateKeys(
        organizationId,
        input.spaceId,
        input.tasks.length,
      );

      const stored: (Task | undefined)[] = new Array<Task | undefined>(input.tasks.length);
      const levels: number[] = [];
      const children = new Map<number, number>();
      input.tasks.forEach((task, index) => {
        if (task.parentIndex !== null && (task.parentIndex < 0 || task.parentIndex >= index)) {
          throw new Error(`The imported task ${String(index)} names a parent after it.`);
        }
        levels.push(task.parentIndex === null ? 1 : (levels[task.parentIndex] ?? 0) + 1);
      });

      for (let level = 1; levels.includes(level); level += 1) {
        const indexes = levels.flatMap((value, index) => (value === level ? [index] : []));
        for (let start = 0; start < indexes.length; start += TASK_BATCH) {
          const batch = indexes.slice(start, start + TASK_BATCH);
          const drafts: TaskDraft[] = batch.map((index) => {
            const task = input.tasks[index];
            if (task === undefined)
              throw new Error(`The imported task ${String(index)} is missing.`);
            const parentIndex = task.parentIndex;
            const parentTask = parentIndex === null ? undefined : stored[parentIndex];
            if (parentIndex !== null && parentTask === undefined) {
              throw new Error(`The parent of the imported task ${String(index)} is not stored.`);
            }
            const siblings = parentIndex === null ? 0 : (children.get(parentIndex) ?? 0);
            if (parentIndex !== null) children.set(parentIndex, siblings + 1);
            return Task.create(
              {
                organizationId,
                placement: { listId: task.listId, spaceId: input.spaceId },
                parent:
                  parentTask === undefined || parentIndex === null
                    ? null
                    : parentTask.asParent(levels[parentIndex] ?? 1, siblings),
                name: task.name,
                description: task.description,
                status: task.status,
                cancelReason: task.cancelReason,
                cancelNote: null,
                priority: task.priority,
                assignees: task.assigneeIds.map(
                  (userId) => roles.get(userId) ?? { userId, role: null },
                ),
                dueDate: task.dueDate,
                startDate: task.startDate,
                estimateMinutes: task.estimateMinutes,
                labels: task.labels,
                createdBy: creator,
              },
              input.statuses,
              now,
            );
          });
          const inserted = await store.tasks.insertMany(
            drafts,
            batch.map((index) => TaskKey.of(keys.prefix, keys.firstNumber + index)),
          );
          inserted.forEach((task, position) => {
            const index = batch[position];
            if (index !== undefined) stored[index] = task;
          });
        }
      }

      const tasks: Task[] = stored.map((task, index) => {
        if (task === undefined)
          throw new Error(`The imported task ${String(index)} was not stored.`);
        return task;
      });
      const checklists: { readonly taskId: string; readonly item: ImportedChecklistItem }[] = [];
      input.tasks.forEach((task, index) => {
        const taskId = tasks[index]?.snapshot.id;
        if (taskId === undefined) return;
        for (const item of Task.draftImportedChecklist(task.checklist)) {
          checklists.push({ taskId, item });
        }
      });
      await store.tasks.insertImportedChecklists(organizationId, checklists);
      const entries = tasks.map((task) => ActivityEntry.forCreation(task.snapshot, creator, now));
      for (let start = 0; start < entries.length; start += ACTIVITY_BATCH) {
        await store.activity.insert(entries.slice(start, start + ACTIVITY_BATCH));
      }
      for (const task of tasks) {
        await store.events.taskCreated(task, creator, input.importId);
      }
      return {
        tasks: tasks.map((task) => ({
          taskId: task.snapshot.id,
          key: task.snapshot.key.format(),
          listId: task.snapshot.listId,
        })),
      };
    });
  }
  // #endregion
}
