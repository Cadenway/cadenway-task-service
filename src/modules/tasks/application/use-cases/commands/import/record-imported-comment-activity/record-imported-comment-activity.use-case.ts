import { ActivityEntry } from '../../../../../domain/aggregates/activity/activity-entry.aggregate.js';
import type { TaskActor } from '../../../../../domain/value-objects/task/task-actor.value-object.js';
import type { TasksStore } from '../../../../models/transactions/tasks-store.model.js';
import type { TasksUnitOfWork } from '../../../../ports/outbound/transactions/task/tasks-unit-of-work.port.js';
import type { RecordImportedCommentActivityInput } from './record-imported-comment-activity.input.js';

/** Activity entries per insert statement. */
const BATCH: number = 1_000;

/**
 * Records the `comment` activity entry of each comment an import created, in the import's write
 * transaction (`openapi/public/imports.yaml`: "The caller is the actor of every creation,
 * recorded as such in the activity logs"). The tasks keep their version 1: their comments are
 * part of their creation, and no `comment.created.v1` is appended.
 */
export class RecordImportedCommentActivity {
  // #region Constructor
  /** Binds the tenant transaction. */
  public constructor(private readonly work: TasksUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Inserts the entries, 1,000 per statement. */
  public async execute(input: RecordImportedCommentActivityInput): Promise<void> {
    if (input.comments.length === 0) return;
    await this.work.run(async (store: TasksStore): Promise<void> => {
      const actor: TaskActor = { type: 'user', id: input.actorUserId };
      const now = await store.clock.now();
      const entries = input.comments.map((comment) =>
        ActivityEntry.forImportedComment(
          { organizationId: input.organizationId, id: comment.taskId, listId: comment.listId },
          actor,
          now,
          comment.commentId,
          comment.excerpt,
        ),
      );
      for (let start = 0; start < entries.length; start += BATCH) {
        await store.activity.insert(entries.slice(start, start + BATCH));
      }
    });
  }
  // #endregion
}
