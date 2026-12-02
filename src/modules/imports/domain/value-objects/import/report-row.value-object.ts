import type { ImportIssueCode } from './import-issue-code.value-object.js';

/**
 * One row of the report of an import (`GET /v1/imports/{importId}/report`): a source item, or one
 * of its issues, with the task created for it.
 */
export interface ReportRow {
  // #region Properties
  /** The `sourceRef` of the item, at most 255 characters, as found. */
  readonly sourceRef: string;

  /** One-based line of a `jira` or `csv` row; `null` for `trello`. */
  readonly line: number | null;

  /** What happened to the item. */
  readonly outcome: 'created' | 'adjusted' | 'skipped';

  /** The issue of the row; `null` for an item created as it was. */
  readonly code: ImportIssueCode | null;

  /** Index of the task created for the item in the plan; `null` when skipped. */
  readonly taskIndex: number | null;
  // #endregion
}
