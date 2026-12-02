import type { Job, JobWorkerRegistry } from '@cadenway/nest-jobs/runtime';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { RunImport } from '../../../../application/use-cases/commands/imports/run-import/run-import.use-case.js';

/**
 * The worker of `task.run-import`: runs `RunImport` in the organization context of its job for the
 * payload `{ importId }`. The last attempt fails the import with `internal-error` instead of
 * throwing; a malformed job is a defect that ends as a dead letter of
 * `task.run-import.dead-letter`. The worker is registered whatever `TASK_IMPORTS_ENABLED` says.
 */
export class RunImportHandler implements OnApplicationBootstrap {
  // #region Constructor
  /** Binds the queue, the use case and the retries of the queue. */
  public constructor(
    private readonly workers: Pick<JobWorkerRegistry, 'work'>,
    private readonly run: Pick<RunImport, 'execute'>,
    private readonly queue: string,
    private readonly retryLimit: number,
  ) {}
  // #endregion

  // #region Methods
  /** Starts consuming the queue. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.workers.work(this.queue, (job: Job) => this.handle(job));
  }

  /** Runs the import of the job. */
  public async handle(job: Job): Promise<void> {
    const importId = (job.payload as { readonly importId?: unknown } | null)?.importId;
    if (job.organizationId === null || typeof importId !== 'string') {
      throw new Error('An import run job needs an organization and an import.');
    }
    await this.run.execute({
      organizationId: job.organizationId.toLowerCase(),
      importId: importId.toLowerCase(),
      lastAttempt: job.attempt > this.retryLimit,
      signal: job.signal,
    });
  }
  // #endregion
}
