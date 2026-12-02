import type { ReportEntry } from './report-entry.value-object.js';

/** What a completed import wrote (`ImportResult` of `openapi/public/imports.yaml`). */
export interface ImportResult {
  // #region Properties
  /** The lists created, in creation order. */
  readonly lists: readonly { readonly listId: string; readonly name: string }[];

  /** Top-level tasks created. */
  readonly tasksCreated: number;

  /** Subtasks created. */
  readonly subtasksCreated: number;

  /** Comments created. */
  readonly commentsCreated: number;

  /** Checklist items created. */
  readonly checklistItemsCreated: number;

  /** Source items for which no task was created. */
  readonly skippedCount: number;

  /** Tasks created with at least one adjustment. */
  readonly adjustedCount: number;

  /** The first 50 issues, skipped first; the report lists all of them. */
  readonly issues: readonly ReportEntry[];

  /** Issues beyond the first 50. */
  readonly issuesOmitted: number;
  // #endregion
}
