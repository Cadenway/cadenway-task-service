/**
 * The jobs of an import, enqueued in the transaction of the change that needs them: they exist if
 * and only if it commits, once per occurrence.
 */
export interface ImportJobs {
  // #region Methods
  /** Enqueues the analysis of one generation of an import. */
  enqueueAnalysis(organizationId: string, importId: string, generation: number): Promise<void>;

  /** Enqueues the run of a started import. */
  enqueueRun(organizationId: string, importId: string): Promise<void>;

  /** Enqueues the deletion of the file of an ended import from Storage. */
  enqueueSourceDeletion(organizationId: string, uploadId: string): Promise<void>;
  // #endregion
}
