import type { Viewer } from '../../../../../domain/value-objects/member/viewer.value-object.js';
import type { TaskUpdate } from '../../../../../domain/value-objects/task/task-update.value-object.js';
import type { LocatedTask } from '../../../../models/task/located-task.model.js';
import type { TasksStore } from '../../../../models/transactions/tasks-store.model.js';
import type { MemberDirectory } from '../../../../ports/outbound/members/membership/member-directory.port.js';
import type { SpaceDirectory } from '../../../../ports/outbound/spaces/space/space-directory.port.js';
import type { TasksUnitOfWork } from '../../../../ports/outbound/transactions/task/tasks-unit-of-work.port.js';
import { ViewerResolver } from '../../../../services/member/viewer-resolver.service.js';
import { TaskChangeWriter } from '../../../../services/task/task-change-writer.service.js';
import { TaskLocator } from '../../../../services/task/task-locator.service.js';
import { TaskRuleGuard } from '../../../../services/task/task-rule-guard.service.js';
import type { DeleteChecklistItemInput } from './delete-checklist-item.input.js';
import type { DeleteChecklistItemOutput } from './delete-checklist-item.output.js';

/**
 * Class DeleteChecklistItem
 *
 * @description
 * Removes an item, ticked or not, of the checklist of a task the actor sees
 * (`DELETE /internal/v1/tasks/{taskKey}/checklist-items/{checklistItemId}`), with `edit` on its
 * list. In one tenant transaction, under the lock of the task: the item row is deleted, the task
 * takes its next version and `task.updated.v1` (`changed: ['checklist']`) is appended to the
 * outbox, so that a failure of any step leaves the item in place. An item the task does not hold,
 * including one already removed, is `checklist-item-not-found` (`Task.removeChecklistItem`): a
 * repeated removal writes and emits nothing.
 */
export class DeleteChecklistItem {
  // #region Properties
  /** The tenant transaction of the use case. */
  private readonly unitOfWork: TasksUnitOfWork;

  /** Resolves the acting member. */
  private readonly viewers: ViewerResolver;

  /** Finds the task. */
  private readonly locator: TaskLocator;

  /** Maps the refusals of the domain. */
  private readonly rules: TaskRuleGuard;

  /** Writes the change. */
  private readonly writer: TaskChangeWriter;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Takes the transaction port and the two directories.
   *
   * @param {TasksUnitOfWork} unitOfWork - The tenant transaction.
   * @param {MemberDirectory} members - The copy of the memberships.
   * @param {SpaceDirectory} spaces - The spaces module.
   * @constructor
   */
  public constructor(
    unitOfWork: TasksUnitOfWork,
    members: MemberDirectory,
    spaces: SpaceDirectory,
  ) {
    this.unitOfWork = unitOfWork;
    this.viewers = new ViewerResolver(members);
    this.locator = new TaskLocator(spaces);
    this.rules = new TaskRuleGuard();
    this.writer = new TaskChangeWriter();
  }
  // #endregion

  // #region Methods
  /**
   * Method execute
   *
   * @description
   * Removes the item.
   *
   * @param {DeleteChecklistItemInput} input - The actor, the task, the item and the versions
   * `If-Match` accepts.
   * @returns {Promise<DeleteChecklistItemOutput>} The version of the task after the removal.
   * @throws {TaskRefusal} `organization-not-found`, `task-not-found`, `role-insufficient`,
   * `task-archived`, `version-mismatch` or `checklist-item-not-found`.
   */
  public async execute(input: DeleteChecklistItemInput): Promise<DeleteChecklistItemOutput> {
    return this.unitOfWork.run(async (store: TasksStore): Promise<DeleteChecklistItemOutput> => {
      const viewer: Viewer = await this.viewers.resolve(
        input.organizationId,
        input.actorUserId,
        true,
      );
      const { task }: LocatedTask = await this.locator.locate(store, {
        organizationId: input.organizationId,
        viewer,
        taskKey: input.taskKey,
        edit: true,
        lock: true,
        archived: 'refuse',
        expectedVersions: input.expectedVersions,
      });
      const now: Date = await store.clock.now();
      const update: TaskUpdate = this.rules.apply((): TaskUpdate =>
        task.removeChecklistItem(input.checklistItemId, now),
      );
      await store.tasks.deleteChecklistItem(
        input.organizationId,
        task.snapshot.id,
        input.checklistItemId,
      );
      await this.writer.commit(store, task, update, input.actorUserId, now);
      return { version: update.task.snapshot.version };
    });
  }
  // #endregion
}
