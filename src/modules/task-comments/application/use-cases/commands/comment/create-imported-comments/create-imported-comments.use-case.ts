import {
  commentExcerpt,
  validateCommentText,
} from '../../../../../domain/policies/comment/comment-text.policy.js';
import type { CommentUnitOfWork } from '../../../../ports/outbound/transactions/comment/comment-unit-of-work.port.js';
import type { CreateImportedCommentsInput } from './create-imported-comments.input.js';
import type { CreateImportedCommentsOutput } from './create-imported-comments.output.js';

/**
 * Creates the comments of an import in the caller's tenant transaction ("Comments" of
 * `openapi/public/imports.yaml`): authored by the person who started the import, without
 * mentions (a source `@name` stays text) and without `comment.created.v1`, so importing a board
 * notifies no one. The caller records their activity entries through the tasks module.
 */
export class CreateImportedComments {
  // #region Constructor
  /** Joins the caller's tenant transaction. */
  public constructor(private readonly unit: CommentUnitOfWork) {}
  // #endregion

  // #region Methods
  /**
   * Inserts the comments in bounded statements.
   *
   * @throws {InvalidCommentError} When a body is blank or longer than 5,000 code points.
   */
  public async execute(input: CreateImportedCommentsInput): Promise<CreateImportedCommentsOutput> {
    if (input.comments.length === 0) return { comments: [] };
    for (const comment of input.comments) validateCommentText(comment.body, []);
    const ids = await this.unit.write((store) =>
      store.comments.insertMany(
        input.comments.map((comment) => ({
          organizationId: input.organizationId,
          taskId: comment.taskId,
          actorType: 'user' as const,
          actorId: input.actorUserId,
          body: comment.body,
          mentions: [],
          replyToCommentId: null,
        })),
      ),
    );
    return {
      comments: input.comments.map((comment, index) => {
        const commentId = ids[index];
        if (commentId === undefined) throw new Error('An imported comment was not stored.');
        return { commentId, taskId: comment.taskId, excerpt: commentExcerpt(comment.body) };
      }),
    };
  }
  // #endregion
}
