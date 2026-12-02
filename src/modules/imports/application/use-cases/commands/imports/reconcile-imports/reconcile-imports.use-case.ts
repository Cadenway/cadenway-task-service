import type { ImportsSystemUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-system-unit-of-work.port.js';
import { ImportLifecycle } from '../../../../services/imports/import-lifecycle.service.js';
import type { ReconcileImportsInput } from './reconcile-imports.input.js';
import type { ReconcileImportsOutput } from './reconcile-imports.output.js';

/** Imports settled per transaction. */
const BATCH: number = 100;

/** Batches of one occurrence at most; the next occurrence goes on with what is left. */
const MAX_BATCHES: number = 50;

/**
 * Class ReconcileImports
 *
 * @description
 * The durable floor of the import lifecycle, run every five minutes by `task.reconcile-imports`:
 * an analysis or a run whose jobs gave up without writing a terminal state (the database failing
 * on the last attempt, a dead letter, a worker gone) stays `analyzing`, `queued` or `running`
 * until a request reads it. This use case settles, in system transactions of 100 imports, every
 * import of every organization whose deadline passed: `failed` with `timed-out` past the 10
 * minutes of its phase ("an analysis or a run longer than 10 minutes fails with `timed-out`",
 * `openapi/public/imports.yaml`), `expired` past the 24 hours of `ready`, each with the deletion of
 * its file enqueued in the same transaction. The rows are locked `FOR UPDATE SKIP LOCKED`, so a
 * request or a job holding one is left to settle it itself, and two replicas share the work.
 */
export class ReconcileImports {
  // #region Properties
  /** Settles and stores imports. */
  private readonly lifecycle = new ImportLifecycle();
  // #endregion

  // #region Constructor
  /** Binds the system unit of work. */
  public constructor(private readonly work: ImportsSystemUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Settles the overdue imports, batch after batch. */
  public async execute(input: ReconcileImportsInput): Promise<ReconcileImportsOutput> {
    let settled = 0;
    for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
      input.signal?.throwIfAborted();
      const count = await this.work.run(async (store): Promise<number> => {
        const now = await store.clock.now();
        const overdue = await store.imports.lockOverdue(now, BATCH);
        for (const entry of overdue) await this.lifecycle.settle(store, entry, now);
        return overdue.length;
      });
      settled += count;
      if (count < BATCH) break;
    }
    return { settled };
  }
  // #endregion
}
