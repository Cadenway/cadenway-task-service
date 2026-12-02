/** One attempt of the analysis job of an import generation. */
export interface AnalyzeImportInput {
  // #region Properties
  /** The organization of the job. */
  readonly organizationId: string;

  /** The import. */
  readonly importId: string;

  /** The analysis generation the job was enqueued for. */
  readonly generation: number;

  /** Whether no retry follows this attempt: an unexpected error then fails the import. */
  readonly lastAttempt: boolean;

  /** Aborted when the attempt can no longer succeed. */
  readonly signal?: AbortSignal;
  // #endregion
}
