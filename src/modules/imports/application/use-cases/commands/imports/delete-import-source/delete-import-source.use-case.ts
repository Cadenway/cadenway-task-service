import type { ImportSourceStorage } from '../../../../ports/outbound/storage/imports/import-source-storage.port.js';
import type { DeleteImportSourceInput } from './delete-import-source.input.js';

/**
 * The job that deletes the file of an ended import from Storage (`deleteImportSourceInternal`),
 * enqueued with the change that ended it. Deleting an absent file succeeds, so a repeated job is
 * harmless; Storage deletes it anyway 48 hours after the transfer expired.
 */
export class DeleteImportSource {
  // #region Constructor
  /** Binds Storage. */
  public constructor(private readonly storage: ImportSourceStorage) {}
  // #endregion

  // #region Methods
  /**
   * Deletes the file.
   *
   * @throws {Error} When Storage cannot answer now: the job retries.
   */
  public async execute(input: DeleteImportSourceInput): Promise<void> {
    await this.storage.delete(input.organizationId, input.uploadId);
  }
  // #endregion
}
