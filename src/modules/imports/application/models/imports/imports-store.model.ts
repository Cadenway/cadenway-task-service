import type { ImportJobs } from '../../ports/outbound/jobs/imports/import-jobs.port.js';
import type { ImportRepository } from '../../ports/outbound/persistence/imports/import-repository.port.js';

/** The repository, the jobs and the clock of one tenant transaction of this module. */
export interface ImportsStore {
  // #region Properties
  /** Reservations, imports and reports. */
  readonly imports: ImportRepository;

  /** The jobs enqueued in the transaction. */
  readonly jobs: ImportJobs;

  /** The instant of the transaction. */
  readonly clock: { readonly now: () => Promise<Date> };
  // #endregion
}
