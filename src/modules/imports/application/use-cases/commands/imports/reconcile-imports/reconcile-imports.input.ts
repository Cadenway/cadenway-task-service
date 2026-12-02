/** One occurrence of the reconciliation of the imports. */
export interface ReconcileImportsInput {
  // #region Properties
  /** Aborted when the attempt can no longer succeed: no new batch starts. */
  readonly signal?: AbortSignal;
  // #endregion
}
