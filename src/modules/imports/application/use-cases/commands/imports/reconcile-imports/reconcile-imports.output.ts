/** What one reconciliation settled. */
export interface ReconcileImportsOutput {
  // #region Properties
  /** Imports moved to `failed` (`timed-out`) or `expired`. */
  readonly settled: number;
  // #endregion
}
