/** A reservation as the API shows it (`ImportUploadReservation`). */
export interface ImportUploadView {
  // #region Properties
  /** UUIDv7 of the reservation. */
  readonly uploadId: string;

  /** The tool the file comes from. */
  readonly source: 'trello' | 'jira' | 'csv';

  /** The file name, trimmed. */
  readonly fileName: string;

  /** The declared media type. */
  readonly contentType: 'application/json' | 'text/csv';

  /** The declared length. */
  readonly sizeBytes: number;

  /** Exclusive expiry of the transfer. */
  readonly expiresAt: Date;
  // #endregion
}
