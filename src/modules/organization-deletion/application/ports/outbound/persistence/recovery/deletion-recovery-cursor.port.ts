import type { DeletionRecoveryPosition } from '../../../../models/recovery/deletion-recovery-position.model.js';

/** Where the recovery of missed deletions resumes the tombstone export of organization-service. */
export interface DeletionRecoveryCursor {
  // #region Methods
  /** Reads the stored position; before the first stored page, the first page and no full scan. */
  read(): Promise<DeletionRecoveryPosition>;

  /**
   * Takes the recovery lock until the commit, so the progress updates of overlapping runs apply
   * one after the other, then reads the stored position.
   */
  lock(): Promise<DeletionRecoveryPosition>;

  /** Stores the position reached. */
  save(position: DeletionRecoveryPosition): Promise<void>;
  // #endregion
}
