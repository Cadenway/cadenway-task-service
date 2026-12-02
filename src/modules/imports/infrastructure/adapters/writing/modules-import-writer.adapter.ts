import { CreateImportedList } from '../../../../spaces/public/list/create-imported-list.js';
import type { CreateImportedComments } from '../../../../task-comments/public/comment/create-imported-comments.js';
import type { CreateImportedTasks } from '../../../../tasks/public/import/create-imported-tasks.js';
import type { RecordImportedCommentActivity } from '../../../../tasks/public/import/record-imported-comment-activity.js';
import type { ImportWriter } from '../../../application/ports/outbound/writing/imports/import-writer.port.js';

/** Comments per call of the comment module, so a call stays a bounded set of statements. */
const COMMENT_BATCH: number = 2_000;

/**
 * `ImportWriter` on the public writes of the spaces, tasks and task-comments modules, each joining
 * the import's write transaction through the same tenant runner. A refusal of a list creation (the
 * space gone or `edit` lost) answers `null`, which fails the run with `space-unavailable`.
 */
export class ModulesImportWriter implements ImportWriter {
  // #region Constructor
  /** Binds the public writes. */
  public constructor(
    private readonly lists: Pick<CreateImportedList, 'execute'>,
    private readonly tasks: Pick<CreateImportedTasks, 'execute'>,
    private readonly comments: Pick<CreateImportedComments, 'execute'>,
    private readonly activity: Pick<RecordImportedCommentActivity, 'execute'>,
  ) {}
  // #endregion

  // #region Methods
  /** Creates one list. */
  public async createList(
    input: Parameters<ImportWriter['createList']>[0],
  ): Promise<{ readonly listId: string; readonly name: string } | null> {
    try {
      return await this.lists.execute(input);
    } catch (error: unknown) {
      if (CreateImportedList.isRefusal(error)) return null;
      throw error;
    }
  }

  /** Creates the tasks. */
  public async createTasks(
    input: Parameters<ImportWriter['createTasks']>[0],
  ): Promise<
    readonly { readonly taskId: string; readonly key: string; readonly listId: string }[]
  > {
    const created = await this.tasks.execute({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      importId: input.importId,
      spaceId: input.spaceId,
      statuses: input.statuses,
      tasks: input.tasks.map((task) => ({
        listId: task.listId,
        parentIndex: task.parentIndex,
        name: task.name,
        description: task.description,
        status: task.status,
        cancelReason: task.cancelReason,
        priority: task.priority,
        assigneeIds: task.assigneeIds,
        labels: task.labels,
        dueDate: task.dueDate,
        startDate: task.startDate,
        estimateMinutes: task.estimateMinutes,
        checklist: task.checklist,
      })),
    });
    return created.tasks;
  }

  /** Creates the comments and records their activity, 2,000 per call. */
  public async createComments(
    input: Parameters<ImportWriter['createComments']>[0],
  ): Promise<number> {
    let created = 0;
    for (let start = 0; start < input.comments.length; start += COMMENT_BATCH) {
      const batch = input.comments.slice(start, start + COMMENT_BATCH);
      const stored = await this.comments.execute({
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        comments: batch.map(({ taskId, body }) => ({ taskId, body })),
      });
      await this.activity.execute({
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        comments: stored.comments.map((comment, index) => ({
          taskId: comment.taskId,
          listId: batch[index]?.listId ?? '',
          commentId: comment.commentId,
          excerpt: comment.excerpt,
        })),
      });
      created += stored.comments.length;
    }
    return created;
  }
  // #endregion
}
