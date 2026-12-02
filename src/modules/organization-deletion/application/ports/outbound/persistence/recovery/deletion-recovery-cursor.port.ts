import type { DeletionRecoveryPosition } from '../../../../models/recovery/deletion-recovery-position.model.js';

/** Where the recovery of missed deletions resumes the tombstone export of organization-service. */
export interface DeletionRecoveryCursor {
  // #region Methods
  /** Reads the stored position; before the first stored page, the first page and no full scan. */
  read(): Promise<DeletionRecoveryPosition>;

  /** Stores the position reached. */
  save(position: DeletionRecoveryPosition): Promise<void>;
  // #endregion
}
