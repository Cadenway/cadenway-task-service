import type { ImportSource } from './import-source.value-object.js';
import type { ImportSpaceStatuses } from './import-space-statuses.value-object.js';

/**
 * What the write transaction read again before the plan is drawn ("Statuses" and "People" of
 * `openapi/public/imports.yaml`): the statuses the space uses now, and the mapped accounts that
 * are still active members other than guests.
 */
export interface ImportWriteContext {
  // #region Properties
  /** The tool the file comes from. */
  readonly source: ImportSource;

  /** The statuses of the space, read in the write transaction. */
  readonly statuses: ImportSpaceStatuses;

  /** The mapped accounts still eligible as assignees, lower-cased. */
  readonly eligibleUserIds: ReadonlySet<string>;
  // #endregion
}
