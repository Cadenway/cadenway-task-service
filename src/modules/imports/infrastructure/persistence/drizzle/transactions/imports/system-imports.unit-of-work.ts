import type { SystemTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';
import type { JobProducer } from '@cadenway/nest-jobs/runtime';
import { sql } from 'drizzle-orm';

import type { ImportsStore } from '../../../../../application/models/imports/imports-store.model.js';
import type { ImportsSystemUnitOfWork } from '../../../../../application/ports/outbound/transactions/imports/imports-system-unit-of-work.port.js';
import { JobsImportQueue } from '../../../../jobs/pg-boss/imports/jobs-import-queue.adapter.js';
import type { ImportQueues } from '../../../../jobs/pg-boss/imports/jobs-import-queue.adapter.js';
import { DrizzleImportRepository } from '../../repositories/imports/drizzle-import.repository.js';

/**
 * The system unit of work of the imports module: one transaction of `SystemTransactionRunner`,
 * which sees every organization, with the repository, the job queues (each job enqueued in the
 * organization of its import) and the clock of that transaction.
 */
export class SystemImportsUnitOfWork implements ImportsSystemUnitOfWork {
  // #region Constructor
  /** Binds the runner, the job producer and the queues. */
  public constructor(
    private readonly runner: SystemTransactionRunner,
    private readonly jobs: JobProducer,
    private readonly queues: ImportQueues,
  ) {}
  // #endregion

  // #region Methods
  /** Runs the work in one system transaction. */
  public run<TResult>(work: (store: ImportsStore) => Promise<TResult>): Promise<TResult> {
    return this.runner.run(async (transaction: TransactionScope) => {
      const result = await transaction.db.execute<{ instant: string }>(
        sql`select to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as instant`,
      );
      const instant = new Date(result.rows[0]?.instant ?? Number.NaN);
      if (Number.isNaN(instant.getTime())) throw new Error('The database gave no instant.');
      return work({
        imports: new DrizzleImportRepository(transaction.db),
        jobs: new JobsImportQueue(transaction, this.jobs, this.queues),
        clock: { now: () => Promise.resolve(instant) },
      });
    });
  }
  // #endregion
}
