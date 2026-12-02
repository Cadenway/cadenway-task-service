import type { Job, JobWorkerRegistry } from '@cadenway/nest-jobs/runtime';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { AnalyzeImport } from '../../../../application/use-cases/commands/imports/analyze-import/analyze-import.use-case.js';

/**
 * The worker of `task.analyze-import`: runs `AnalyzeImport` in the organization context of its job,
 * which the runtime restores, for the payload `{ importId, generation }`. The last attempt fails
 * the import with `internal-error` instead of throwing; a malformed job, or one without
 * organization, is a defect that fails and ends as a dead letter of
 * `task.analyze-import.dead-letter` (the MODULE.md of the module says what an operator does with
 * it). The worker is registered whatever `TASK_IMPORTS_ENABLED` says.
 */
export class AnalyzeImportHandler implements OnApplicationBootstrap {
  // #region Constructor
  /** Binds the queue, the use case and the retries of the queue. */
  public constructor(
    private readonly workers: Pick<JobWorkerRegistry, 'work'>,
    private readonly analyze: Pick<AnalyzeImport, 'execute'>,
    private readonly queue: string,
    private readonly retryLimit: number,
  ) {}
  // #endregion

  // #region Methods
  /** Starts consuming the queue. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.workers.work(this.queue, (job: Job) => this.handle(job));
  }

  /** Analyzes the import of the job. */
  public async handle(job: Job): Promise<void> {
    const payload = job.payload as {
      readonly importId?: unknown;
      readonly generation?: unknown;
    } | null;
    const importId = payload?.importId;
    const generation = payload?.generation;
    if (
      job.organizationId === null ||
      typeof importId !== 'string' ||
      typeof generation !== 'number' ||
      !Number.isSafeInteger(generation)
    ) {
      throw new Error('An import analysis job needs an organization, an import and a generation.');
    }
    await this.analyze.execute({
      organizationId: job.organizationId.toLowerCase(),
      importId: importId.toLowerCase(),
      generation,
      lastAttempt: job.attempt > this.retryLimit,
      signal: job.signal,
    });
  }
  // #endregion
}
