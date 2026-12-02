/** The comments an import created on its tasks, to record in their activity logs. */
export interface RecordImportedCommentActivityInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The person who started the import, the author of every comment. */
  readonly actorUserId: string;

  /** One entry per comment, in creation order. */
  readonly comments: readonly {
    /** The imported task. */
    readonly taskId: string;

    /** Its list. */
    readonly listId: string;

    /** The stored comment. */
    readonly commentId: string;

    /** At most 240 Unicode code points of its Markdown. */
    readonly excerpt: string;
  }[];
  // #endregion
}
