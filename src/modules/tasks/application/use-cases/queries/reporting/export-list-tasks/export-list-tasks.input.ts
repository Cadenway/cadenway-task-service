import type { TaskFilterInput } from '../../../../models/query/task-filter-input.model.js';
import type { TaskOrder } from '../../../../models/query/task-order.model.js';

/** Validated export scope, filters and ordering. */
export interface ExportListTasksInput {
  // #region Properties
  /** The verified tenant, actor, list and requested selection. */
  readonly organizationId: string;
  readonly actorUserId: string;
  readonly listId: string;
  readonly filter: TaskFilterInput;
  readonly order: TaskOrder;
  readonly sheetSort: { readonly column: string; readonly direction: 'asc' | 'desc' } | null;

  /** BCP 47 tag of the language of the headers and labels, English without it. */
  readonly language?: string | undefined;

  /** Stops reading the snapshot when its consumer disconnects or exceeds its deadline. */
  readonly signal?: AbortSignal;
  // #endregion
}
