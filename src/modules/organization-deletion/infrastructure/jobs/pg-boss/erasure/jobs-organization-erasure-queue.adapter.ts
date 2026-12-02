import type { TransactionScope } from '@cadenway/nest-common/database';
import type { JobEnqueueResult, JobProducer } from '@cadenway/nest-jobs/runtime';
import { context, propagation } from '@opentelemetry/api';

import type { OrganizationErasureQueue } from '../../../../application/ports/outbound/jobs/erasure/organization-erasure-queue.port.js';

/** Reads the `traceparent` of the active OpenTelemetry context, absent without a span. */
function activeTraceparent(): string | undefined {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  return carrier.traceparent;
}

/**
 * `OrganizationErasureQueue` on the `task.erase-organization` queue, bound to the transaction of a
 * unit of work, tenant or system: the job row is inserted through its connection with the envelope
 * of the organization, so the worker runs it in that organization, and it exists if and only if the
 * transaction commits. The occurrence key `erase`, scoped by the kit to the queue and the
 * organization, enqueues one job per organization while its row is kept. The payload holds the
 * `traceparent` only.
 */
export class JobsOrganizationErasureQueue implements OrganizationErasureQueue {
  // #region Constructor
  /** Binds the queue to a transaction. */
  public constructor(
    private readonly transaction: TransactionScope,
    private readonly jobs: JobProducer,
    private readonly queue: string,
  ) {}
  // #endregion

  // #region Methods
  /** Enqueues the erasure of the organization. */
  public async enqueue(organizationId: string): Promise<boolean> {
    const traceparent: string | undefined = activeTraceparent();
    const result: JobEnqueueResult = await this.jobs.enqueue(
      { client: this.transaction.client, organizationId },
      this.queue,
      traceparent === undefined ? {} : { traceparent },
      { occurrenceKey: 'erase' },
    );
    return !result.duplicate;
  }
  // #endregion
}
