/** A list the import will create, with its task count (`ImportAnalysisList`). */
export interface AnalysisList {
  // #region Properties
  /** The board id, the Jira project or the CSV `list` value. */
  readonly sourceRef: string;

  /** The name of the new list. */
  readonly name: string;

  /** Tasks and subtasks the list will receive, skipped items excluded. */
  readonly taskCount: number;
  // #endregion
}
