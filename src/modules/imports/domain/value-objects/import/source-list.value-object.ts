/**
 * A list the import creates (`ImportAnalysisList` of `openapi/public/imports.yaml`): the board,
 * the Jira project or the value of the CSV `list` column, with the name the list takes.
 */
export interface SourceList {
  // #region Properties
  /** The board id, the Jira project or the CSV `list` value. */
  readonly sourceRef: string;

  /** The name of the new list, trimmed, 1 to 80 characters. */
  readonly name: string;
  // #endregion
}
