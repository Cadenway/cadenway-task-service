import type { ImportStatusKey } from './import-status-key.value-object.js';

/**
 * The status and member mapping of `start` (`ImportStart` of `openapi/public/imports.yaml`), as
 * sent: an omitted status takes its suggestion, an omitted person stays unassigned.
 */
export interface ImportMapping {
  // #region Properties
  /** Source statuses mapped to a status key. */
  readonly statusMapping: readonly { readonly value: string; readonly status: ImportStatusKey }[];

  /** Source people mapped to an account. */
  readonly memberMapping: readonly { readonly value: string; readonly userId: string }[];
  // #endregion
}
