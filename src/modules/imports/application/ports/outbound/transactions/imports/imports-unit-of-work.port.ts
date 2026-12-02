import type { ImportsStore } from '../../../../models/imports/imports-store.model.js';

/**
 * Opens or joins the tenant transaction of the organization of the context, with the store of
 * this module bound to it; the list, task and comment writes of a run join it too.
 */
export interface ImportsUnitOfWork {
  // #region Methods
  /** Runs `work` in one tenant transaction: it commits when the work resolves. */
  run<TResult>(work: (store: ImportsStore) => Promise<TResult>): Promise<TResult>;
  // #endregion
}
