import type { Job, JobScheduler, JobWorkerRegistry } from '@cadenway/nest-jobs/runtime';
import { Logger, type OnApplicationBootstrap } from '@nestjs/common';

import type { ReconcileImports } from '../../../../application/use-cases/commands/imports/reconcile-imports/reconcile-imports.use-case.js';

/**
 * Registers the system schedule of `task.reconcile-imports`, every five minutes in UTC, on every
 * replica (the same durable schedule), and runs `ReconcileImports` for each occurrence. A job with
 * an organization is a defect and fails. Registered whatever `TASK_IMPORTS_ENABLED` says, so an
 * import started before the switch was turned off still reaches a terminal state.
 */
export class ReconcileImportsHandler implements OnApplicationBootstrap {
  // #region Properties
  /** Reports counts only. */
  private readonly logger = new Logger(ReconcileImportsHandler.name);
  // #endregion

  // #region Constructor
  /** Binds the queue, its schedule and the use case. */
  public constructor(
    private readonly workers: Pick<JobWorkerRegistry, 'work'>,
    private readonly scheduler: Pick<JobScheduler, 'schedule'>,
    private readonly reconcile: Pick<ReconcileImports, 'execute'>,
    private readonly queue: string,
  ) {}
  // #endregion

  // #region Methods
  /** Registers the schedule and starts consuming its occurrences. */
  public async onApplicationBootstrap(): Promise<void> {
    await this.scheduler.schedule(this.queue, '*/5 * * * *', {
      key: 'every-five-minutes',
      timeZone: 'UTC',
    });
    await this.workers.work(this.queue, (job: Job) => this.handle(job));
  }

  /** Settles the overdue imports of every organization. */
  public async handle(job: Job): Promise<void> {
    if (job.organizationId !== null) throw new Error('The import reconciliation is a system job.');
    const { settled } = await this.reconcile.execute({ signal: job.signal });
    if (settled > 0) this.logger.log({ jobId: job.id, settled }, 'Overdue imports settled');
  }
  // #endregion
}
