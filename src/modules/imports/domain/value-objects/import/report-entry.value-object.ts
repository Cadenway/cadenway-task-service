import type { ImportIssueCode } from './import-issue-code.value-object.js';

/**
 * A row of the report as it is kept once the import completed: the `ReportRow` of the plan with
 * the key of the task created for it (`ImportIssue` of `openapi/public/imports.yaml` for the rows
 * that carry an issue).
 */
export interface ReportEntry {
  // #region Properties
  /** The `sourceRef` of the item, at most 255 characters, as found. */
  readonly sourceRef: string;

  /** One-based line of a `jira` or `csv` row; `null` for `trello`. */
  readonly line: number | null;

  /** What happened to the item. */
  readonly outcome: 'created' | 'adjusted' | 'skipped';

  /** The issue of the row; `null` for an item created as it was. */
  readonly code: ImportIssueCode | null;

  /** Key of the task created for the item; `null` when it was skipped. */
  readonly taskKey: string | null;
  // #endregion
}
