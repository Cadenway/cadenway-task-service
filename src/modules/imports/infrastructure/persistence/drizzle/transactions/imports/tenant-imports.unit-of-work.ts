import type { TenantTransactionRunner, TransactionScope } from '@cadenway/nest-common/database';
import type { JobProducer } from '@cadenway/nest-jobs/runtime';
import { sql } from 'drizzle-orm';

import type { ImportsStore } from '../../../../../application/models/imports/imports-store.model.js';
import type { ImportsUnitOfWork } from '../../../../../application/ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import { JobsImportQueue } from '../../../../jobs/pg-boss/imports/jobs-import-queue.adapter.js';
import type { ImportQueues } from '../../../../jobs/pg-boss/imports/jobs-import-queue.adapter.js';
import { DrizzleImportRepository } from '../../repositories/imports/drizzle-import.repository.js';

/** Reads the instant of the transaction once, to the millisecond. */
async function transactionInstant(transaction: TransactionScope): Promise<Date> {
  const result = await transaction.db.execute<{ instant: string }>(
    sql`select to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as instant`,
  );
  const instant = new Date(result.rows[0]?.instant ?? Number.NaN);
  if (Number.isNaN(instant.getTime())) throw new Error('The database gave no instant.');
  return instant;
}

/**
 * The tenant unit of work of the imports module: the repository, the job queues and the clock of
 * one transaction of `TenantTransactionRunner`, which the list, task and comment writes of a run
 * join, since their modules run on the same runner.
 */
export class TenantImportsUnitOfWork implements ImportsUnitOfWork {
  // #region Constructor
  /** Binds the runner, the job producer and the queues. */
  public constructor(
    private readonly runner: TenantTransactionRunner,
    private readonly jobs: JobProducer,
    private readonly queues: ImportQueues,
  ) {}
  // #endregion

  // #region Methods
  /** Runs the work in one tenant transaction. */
  public run<TResult>(work: (store: ImportsStore) => Promise<TResult>): Promise<TResult> {
    return this.runner.run((transaction: TransactionScope) => {
      let instant: Promise<Date> | undefined;
      return work({
        imports: new DrizzleImportRepository(transaction.db),
        jobs: new JobsImportQueue(transaction, this.jobs, this.queues),
        clock: { now: () => (instant ??= transactionInstant(transaction)) },
      });
    });
  }
  // #endregion
}
