import type { ImportSourceContent } from '../../../../models/imports/import-source-content.model.js';

/**
 * The import sources of storage-service (`readImportSourceInternal`,
 * `deleteImportSourceInternal`), called as task-service's own system actor in the organization of
 * the import. Never called inside a transaction.
 */
export interface ImportSourceStorage {
  // #region Methods
  /**
   * Reads the bytes of an uploaded file.
   *
   * @returns The bytes, or `missing` for a source never transferred, deleted, foreign or no longer
   * matching its declaration.
   * @throws {Error} When Storage cannot answer now; the job retries.
   */
  read(
    organizationId: string,
    uploadId: string,
    signal?: AbortSignal,
  ): Promise<ImportSourceContent>;

  /**
   * Deletes the file; an absent one counts as deleted.
   *
   * @throws {Error} When Storage cannot answer now; the job retries.
   */
  delete(organizationId: string, uploadId: string): Promise<void>;
  // #endregion
}
