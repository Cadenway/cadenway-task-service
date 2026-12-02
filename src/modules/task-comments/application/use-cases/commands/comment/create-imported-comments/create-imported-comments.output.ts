/** The comments an import created, in the order of the input. */
export interface CreateImportedCommentsOutput {
  // #region Properties
  /** One entry per input comment. */
  readonly comments: readonly {
    /** The stored comment. */
    readonly commentId: string;

    /** Its task. */
    readonly taskId: string;

    /** At most 240 Unicode code points of its body, for the activity log. */
    readonly excerpt: string;
  }[];
  // #endregion
}
