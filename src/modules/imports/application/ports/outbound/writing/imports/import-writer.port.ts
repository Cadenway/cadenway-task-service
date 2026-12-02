import type { ImportSpaceStatuses } from '../../../../../domain/value-objects/import/import-space-statuses.value-object.js';
import type { PlannedTask } from '../../../../../domain/value-objects/import/planned-task.value-object.js';

/**
 * The writes of a run through the modules that own lists, tasks and comments, all joining the
 * import's write transaction ("What is written" of `openapi/public/imports.yaml`).
 */
export interface ImportWriter {
  // #region Methods
  /**
   * Creates a list at the end of the space, its fact carrying `importId`.
   *
   * @throws {ImportWriteFailure} `space-unavailable` when the space is gone or the importer lost
   * `edit` on it.
   */
  createList(input: {
    readonly organizationId: string;
    readonly actorUserId: string;
    readonly spaceId: string;
    readonly name: string;
    readonly importId: string;
  }): Promise<{ readonly listId: string; readonly name: string }>;

  /** Creates the tasks in order with the next keys of the space; returns their ids and keys. */
  createTasks(input: {
    readonly organizationId: string;
    readonly actorUserId: string;
    readonly importId: string;
    readonly spaceId: string;
    readonly statuses: ImportSpaceStatuses;
    readonly tasks: readonly (PlannedTask & { readonly listId: string })[];
  }): Promise<
    readonly { readonly taskId: string; readonly key: string; readonly listId: string }[]
  >;

  /**
   * Creates the comments of the tasks, in order, and records them in the activity logs; returns
   * how many it created.
   */
  createComments(input: {
    readonly organizationId: string;
    readonly actorUserId: string;
    readonly comments: readonly {
      readonly taskId: string;
      readonly listId: string;
      readonly body: string;
    }[];
  }): Promise<number>;
  // #endregion
}
