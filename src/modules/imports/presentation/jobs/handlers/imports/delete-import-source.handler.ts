import type { Job, JobWorkerRegistry } from '@cadenway/nest-jobs/runtime';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { DeleteImportSource } from '../../../../application/use-cases/commands/imports/delete-import-source/delete-import-source.use-case.js';

/**
 * The worker of `task.delete-import-source`: deletes the file of an ended import from Storage for
 * the payload `{ uploadId }`, retried on the settings of `src/config/job-queues.ts`; a job given up
 * ends as a dead letter of `task.delete-import-source.dead-letter`, and Storage deletes the file
 * anyway 48 hours after its transfer expired.
 */
export class DeleteImportSourceHandler implements OnApplicationBootstrap {
  // #region Constructor
  /** Binds the queue and the use case. */
  public constructor(
    private readonly workers: Pick<JobWorkerRegistry, 'work'>,
    private readonly deletion: Pick<DeleteImportSource, 'execute'>,
    private readonly queue: string,
  ) {}
  // #endregion

  // #region Methods
  /** Starts consuming the queue. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.workers.work(this.queue, (job: Job) => this.handle(job));
  }

  /** Deletes the file of the job. */
  public async handle(job: Job): Promise<void> {
    const uploadId = (job.payload as { readonly uploadId?: unknown } | null)?.uploadId;
    if (job.organizationId === null || typeof uploadId !== 'string') {
      throw new Error('An import source deletion job needs an organization and an upload.');
    }
    await this.deletion.execute({
      organizationId: job.organizationId.toLowerCase(),
      uploadId: uploadId.toLowerCase(),
    });
  }
  // #endregion
}
