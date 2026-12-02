/**
 * Where the recovery of missed deletions stands in the tombstone export of organization-service:
 * the cursor of the page to read and its daily full scans, which read the export again from its
 * first page.
 */
export interface DeletionRecoveryPosition {
  // #region Properties
  /** The cursor of the page to read, `null` for the first page. */
  readonly cursor: string | null;

  /** When the full scan in progress started, `null` between full scans; it can span runs. */
  readonly fullScanStartedAt: Date | null;

  /** When the last full scan that reached the end of the export started, `null` before any. */
  readonly lastFullScanAt: Date | null;
  // #endregion
}
