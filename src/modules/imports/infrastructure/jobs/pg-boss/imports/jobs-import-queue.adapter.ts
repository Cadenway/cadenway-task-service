import type { TransactionScope } from '@cadenway/nest-common/database';
import type { JobProducer } from '@cadenway/nest-jobs/runtime';
import { context, propagation } from '@opentelemetry/api';

import type { ImportJobs } from '../../../../application/ports/outbound/jobs/imports/import-jobs.port.js';

/** The queues of the import jobs (`src/config/job-queues.ts`). */
export interface ImportQueues {
  // #region Properties
  /** `task.analyze-import`. */
  readonly analyze: string;

  /** `task.run-import`. */
  readonly run: string;

  /** `task.delete-import-source`. */
  readonly deleteSource: string;
  // #endregion
}

/** Reads the `traceparent` of the active OpenTelemetry context, absent without a span. */
function activeTraceparent(): string | undefined {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier.traceparent;
}

/**
 * `ImportJobs` on the pg-boss queues of `@cadenway/nest-jobs`, bound to the tenant transaction of
 * a unit of work: a job row exists if and only if the transaction commits, in the organization of
 * the import. The occurrence keys make each enqueue once: one analysis per import generation
 * (`<importId>:<generation>`), one run per import, one deletion per reservation. The payloads hold
 * ids only.
 */
export class JobsImportQueue implements ImportJobs {
  // #region Constructor
  /** Binds the queues to a transaction. */
  public constructor(
    private readonly transaction: TransactionScope,
    private readonly jobs: JobProducer,
    private readonly queues: ImportQueues,
  ) {}
  // #endregion

  // #region Methods
  /** Enqueues the analysis of a generation. */
  public async enqueueAnalysis(
    organizationId: string,
    importId: string,
    generation: number,
  ): Promise<void> {
    await this.enqueue(
      organizationId,
      this.queues.analyze,
      { importId, generation },
      `${importId}:${String(generation)}`,
    );
  }

  /** Enqueues the run. */
  public async enqueueRun(organizationId: string, importId: string): Promise<void> {
    await this.enqueue(organizationId, this.queues.run, { importId }, importId);
  }

  /** Enqueues the deletion of a file. */
  public async enqueueSourceDeletion(organizationId: string, uploadId: string): Promise<void> {
    await this.enqueue(organizationId, this.queues.deleteSource, { uploadId }, uploadId);
  }

  /** Inserts a job with the `traceparent` of the request. */
  private async enqueue(
    organizationId: string,
    queue: string,
    payload: Readonly<Record<string, unknown>>,
    occurrenceKey: string,
  ): Promise<void> {
    const traceparent = activeTraceparent();
    await this.jobs.enqueue(
      { client: this.transaction.client, organizationId },
      queue,
      traceparent === undefined ? payload : { ...payload, traceparent },
      { occurrenceKey },
    );
  }
  // #endregion
}
