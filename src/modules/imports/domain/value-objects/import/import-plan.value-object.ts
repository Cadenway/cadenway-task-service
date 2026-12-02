import type { PlannedTask } from './planned-task.value-object.js';
import type { ReportRow } from './report-row.value-object.js';
import type { SourceList } from './source-list.value-object.js';

/** Everything the write transaction of a run creates, prepared in memory before it begins. */
export interface ImportPlan {
  // #region Properties
  /** The lists, in creation order. */
  readonly lists: readonly SourceList[];

  /** The tasks, parents before their subtasks, in the order their keys are taken. */
  readonly tasks: readonly PlannedTask[];

  /** The rows of the report, in source order. */
  readonly report: readonly ReportRow[];

  /** Source items for which no task is created. */
  readonly skippedCount: number;

  /** Tasks created with at least one adjustment. */
  readonly adjustedCount: number;
  // #endregion
}
