import type { ImportCancelReason } from './import-cancel-reason.value-object.js';
import type { ImportPriority } from './import-priority.value-object.js';
import type { ImportStatusKey } from './import-status-key.value-object.js';
import type { SourceChecklistItem } from './source-checklist-item.value-object.js';

/**
 * A task the run creates, every field already within the bounds of a task: the tasks module
 * checks it again and refuses nothing an import prepared.
 */
export interface PlannedTask {
  // #region Properties
  /** Index of its source item in the document. */
  readonly itemIndex: number;

  /** Index of its list in the plan. */
  readonly listIndex: number;

  /** Index of its parent among the planned tasks, always an earlier one; `null` at the top. */
  readonly parentIndex: number | null;

  /** Name, trimmed, 1 to 300 characters. */
  readonly name: string;

  /** Description, 50,000 characters at most, or `null`. */
  readonly description: string | null;

  /** Status, one the space uses at the write. */
  readonly status: ImportStatusKey;

  /** Reason of a task created `cancelled`, `null` otherwise. */
  readonly cancelReason: ImportCancelReason | null;

  /** Priority. */
  readonly priority: ImportPriority;

  /** Accounts to assign, eligible at the write, 20 at most. */
  readonly assigneeIds: readonly string[];

  /** Labels, 20 at most, each 1 to 32 characters, distinct without regard to case. */
  readonly labels: readonly string[];

  /** Due date `YYYY-MM-DD`, or `null`. */
  readonly dueDate: string | null;

  /** Start date, never without a due date nor after it, or `null`. */
  readonly startDate: string | null;

  /** Estimate in whole minutes, 1 to 60,000, or `null`. */
  readonly estimateMinutes: number | null;

  /** Checklist items, 100 at most, each 1 to 300 characters. */
  readonly checklist: readonly SourceChecklistItem[];

  /** Comment bodies with their header line, each 1 to 5,000 characters. */
  readonly comments: readonly string[];
  // #endregion
}
