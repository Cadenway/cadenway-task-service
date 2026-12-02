/** The comments of an import's tasks, created in the import's write transaction. */
export interface CreateImportedCommentsInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The person who started the import, the author of every comment. */
  readonly actorUserId: string;

  /** The comments in source order, each 1 to 5,000 Unicode code points with its header line. */
  readonly comments: readonly {
    /** A task the import just created. */
    readonly taskId: string;

    /** The Markdown body. */
    readonly body: string;
  }[];
  // #endregion
}
