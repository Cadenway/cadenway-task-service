/**
 * Where the recovery of missed deletions stands: the cursor of the tombstone export of
 * organization-service, its daily full scans, which read that export again from its first page, and
 * the reconciliation of the intake stops that follows the tombstones of a full scan.
 */
export interface DeletionRecoveryPosition {
  // #region Properties
  /** The cursor of the page to read in the tombstone export, `null` for the first page. */
  readonly cursor: string | null;

  /** When the full scan in progress started, `null` between full scans; it can span runs. */
  readonly fullScanStartedAt: Date | null;

  /** When the last full scan that finished its reconciliation started, `null` before any. */
  readonly lastFullScanAt: Date | null;

  /**
   * The step of the reconciliation of the full scan in progress, once its tombstones are read:
   * `pending` pages the pending-deletion export, `lookup` confirms the stops it did not list;
   * `null` while the tombstones are read and between full scans.
   */
  readonly reconciliationPhase: 'pending' | 'lookup' | null;

  /**
   * In `pending`, the cursor of the next page of the pending-deletion export (`null` for the
   * first); in `lookup`, the last organization confirmed (`null` before the first); `null` otherwise.
   */
  readonly reconciliationCursor: string | null;
  // #endregion
}
