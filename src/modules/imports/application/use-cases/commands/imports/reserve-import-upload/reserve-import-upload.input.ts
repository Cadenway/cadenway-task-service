import type { ImportSource } from '../../../../../domain/value-objects/import/import-source.value-object.js';

/** A declared file to upload, for the verified person and organization. */
export interface ReserveImportUploadInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The verified person. */
  readonly actorUserId: string;

  /** The tool the file comes from. */
  readonly source: ImportSource;

  /** The file name as chosen. */
  readonly fileName: string;

  /** The declared media type. */
  readonly contentType: 'application/json' | 'text/csv';

  /** The declared length in bytes. */
  readonly sizeBytes: number;
  // #endregion
}
