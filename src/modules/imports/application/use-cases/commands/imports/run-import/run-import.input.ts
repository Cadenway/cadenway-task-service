/** One attempt of the run job of an import. */
export interface RunImportInput {
  // #region Properties
  /** The organization of the job. */
  readonly organizationId: string;

  /** The import. */
  readonly importId: string;

  /** Whether no retry follows this attempt: an unexpected error then fails the import. */
  readonly lastAttempt: boolean;

  /** Aborted when the attempt can no longer succeed. */
  readonly signal?: AbortSignal;
  // #endregion
}
