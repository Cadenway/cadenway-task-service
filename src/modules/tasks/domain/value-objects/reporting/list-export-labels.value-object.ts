import type { PriorityKey } from '../task/priority-key.value-object.js';
import type { StatusKey } from '../task/status-key.value-object.js';

/** The texts the list CSV export writes itself, in one language (`exportListTasks`). */
export interface ListExportLabels {
  // #region Properties
  /** The seven fixed header cells, before the custom field names. */
  readonly headers: readonly string[];

  /** Default label of each status. */
  readonly statuses: Readonly<Record<StatusKey, string>>;

  /** Default label of each priority. */
  readonly priorities: Readonly<Record<PriorityKey, string>>;
  // #endregion
}
