import { CONFIG } from '@cadenway/nest-common';
import { JobScheduler, JobWorkerRegistry } from '@cadenway/nest-jobs/runtime';
import { EventConsumers } from '@cadenway/nest-messaging';
import type { EventRedelivery } from '@cadenway/nest-messaging';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import {
  ERASE_ORGANIZATION_QUEUE,
  RECOVER_DELETED_ORGANIZATIONS_QUEUE,
} from '../../../../../../config/job-queues.js';
import { ApplyOrganizationDeletionEvent } from '../../../../application/use-cases/commands/deletion/apply-organization-deletion-event/apply-organization-deletion-event.use-case.js';
import { EraseOrganization } from '../../../../application/use-cases/commands/erasure/erase-organization/erase-organization.use-case.js';
import { RecoverDeletedOrganizations } from '../../../../application/use-cases/commands/recovery/recover-deleted-organizations/recover-deleted-organizations.use-case.js';
import { EraseOrganizationHandler } from '../../../../presentation/jobs/handlers/erasure/erase-organization.handler.js';
import { RecoverDeletedOrganizationsHandler } from '../../../../presentation/jobs/handlers/recovery/recover-deleted-organizations.handler.js';
import { OrganizationDeletionEventsHandler } from '../../../../presentation/messaging/handlers/deletion/organization-deletion-events.handler.js';

/**
 * The redelivery schedule of the deletion consumers, the one of the member event consumers: 1 s,
 * 5 s, 30 s, 2 min, 10 min, 30 min, then every hour, 32 deliveries, about 25 h 43 min before the
 * dead letter, within half the seven-day retention of `EVENTS`.
 */
const deletionEventsRedelivery: EventRedelivery = Object.freeze({
  delaysMs: Object.freeze([1_000, 5_000, 30_000, 120_000, 600_000, 1_800_000, 3_600_000]),
  maxDeliveries: 32,
});

/** Binds the deletion consumers, the erasure worker and the recovery schedule. */
export const organizationDeletionHandlerProviders: readonly FactoryProvider[] = [
  {
    provide: OrganizationDeletionEventsHandler,
    inject: [EventConsumers, ApplyOrganizationDeletionEvent, CONFIG],
    useFactory: (
      consumers: EventConsumers,
      apply: ApplyOrganizationDeletionEvent,
      config: AppConfig,
    ): OrganizationDeletionEventsHandler =>
      new OrganizationDeletionEventsHandler(
        consumers,
        apply,
        deletionEventsRedelivery,
        config.TASK_ORGANIZATION_DELETION_ENABLED,
      ),
  },
  {
    provide: EraseOrganizationHandler,
    inject: [JobWorkerRegistry, EraseOrganization],
    useFactory: (workers: JobWorkerRegistry, erase: EraseOrganization): EraseOrganizationHandler =>
      new EraseOrganizationHandler(workers, erase, ERASE_ORGANIZATION_QUEUE),
  },
  {
    provide: RecoverDeletedOrganizationsHandler,
    inject: [JobWorkerRegistry, JobScheduler, RecoverDeletedOrganizations, CONFIG],
    useFactory: (
      workers: JobWorkerRegistry,
      scheduler: JobScheduler,
      recover: RecoverDeletedOrganizations,
      config: AppConfig,
    ): RecoverDeletedOrganizationsHandler =>
      new RecoverDeletedOrganizationsHandler(
        workers,
        scheduler,
        recover,
        RECOVER_DELETED_ORGANIZATIONS_QUEUE,
        config.TASK_ORGANIZATION_DELETION_ENABLED,
      ),
  },
];
