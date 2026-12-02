import type { ImportSource } from './import-source.value-object.js';

/**
 * An upload reservation of an import file (`ImportUploadReservation` of the task-service internal
 * contract): allocated for one person and organization, its transfer valid five minutes, unused
 * until an import is created from it, lapsed one hour after it was made.
 */
export interface ImportUploadState {
  // #region Properties
  /** UUIDv7 of the reservation, the identifier of the source object in Storage. */
  readonly id: string;

  /** Organization of the reservation. */
  readonly organizationId: string;

  /** The person who reserved it. */
  readonly createdBy: string;

  /** The tool the file comes from. */
  readonly source: ImportSource;

  /** The file name, trimmed. */
  readonly fileName: string;

  /** The declared media type. */
  readonly contentType: 'application/json' | 'text/csv';

  /** The declared length in bytes. */
  readonly sizeBytes: number;

  /** When it was made. */
  readonly createdAt: Date;

  /** Exclusive expiry of the transfer, five minutes after it was made. */
  readonly expiresAt: Date;

  /** The import created from it, or `null` while unused. */
  readonly importId: string | null;
  // #endregion
}
