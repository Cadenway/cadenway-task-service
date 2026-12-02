import type { ImportsStore } from '../../../../models/imports/imports-store.model.js';

/**
 * Opens a system transaction of this module, which sees the imports of every organization: the
 * reconciliation of the imports whose deadline passed while no request or job settled them.
 */
export interface ImportsSystemUnitOfWork {
  // #region Methods
  /** Runs `work` in one system transaction: it commits when the work resolves. */
  run<TResult>(work: (store: ImportsStore) => Promise<TResult>): Promise<TResult>;
  // #endregion
}
