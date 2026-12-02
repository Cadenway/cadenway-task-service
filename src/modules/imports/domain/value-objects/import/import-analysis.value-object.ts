import type { AnalysisList } from './analysis-list.value-object.js';
import type { AnalysisMember } from './analysis-member.value-object.js';
import type { AnalysisStatus } from './analysis-status.value-object.js';
import type { SourceColumn } from './source-column.value-object.js';

/**
 * What a file holds, read without writing anything (`ImportAnalysis` of
 * `openapi/public/imports.yaml`). The counts exclude the items the run will skip.
 */
export interface ImportAnalysis {
  // #region Properties
  /** Top-level tasks to create. */
  readonly taskCount: number;

  /** Subtasks to create. */
  readonly subtaskCount: number;

  /** Comments to create, 20,000 at most. */
  readonly commentCount: number;

  /** Checklist items to create. */
  readonly checklistItemCount: number;

  /** Source items that will not become tasks. */
  readonly skippedCount: number;

  /** Attachments the source references, which are never copied. */
  readonly attachmentCount: number;

  /** The lists to create, 1 to 20. */
  readonly lists: readonly AnalysisList[];

  /** The 200 most used distinct statuses, most used first. */
  readonly statuses: readonly AnalysisStatus[];

  /** Distinct statuses beyond the first 200. */
  readonly statusesOmitted: number;

  /** The 200 most used distinct people, most used first. */
  readonly members: readonly AnalysisMember[];

  /** People beyond the first 200. */
  readonly membersOmitted: number;

  /** The columns of a `jira` or `csv` file; empty for `trello`. */
  readonly columns: readonly SourceColumn[];
  // #endregion
}
