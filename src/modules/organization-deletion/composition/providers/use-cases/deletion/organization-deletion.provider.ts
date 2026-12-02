import { CONFIG, InternalTokenSigner } from '@cadenway/nest-common';
import { TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { ERASE_ORGANIZATION_QUEUE, jobQueues } from '../../../../../../config/job-queues.js';
import { FindOrganizationMember } from '../../../../../organization-members/public/membership/find-organization-member.js';
import type { OrganizationDeletionUnitOfWork } from '../../../../application/ports/outbound/transactions/deletion/organization-deletion-unit-of-work.port.js';
import { ApplyOrganizationDeletionEvent } from '../../../../application/use-cases/commands/deletion/apply-organization-deletion-event/apply-organization-deletion-event.use-case.js';
import { EraseOrganization } from '../../../../application/use-cases/commands/erasure/erase-organization/erase-organization.use-case.js';
import { RecoverDeletedOrganizations } from '../../../../application/use-cases/commands/recovery/recover-deleted-organizations/recover-deleted-organizations.use-case.js';
import { GetOrganizationContentCounts } from '../../../../application/use-cases/queries/counts/get-organization-content-counts/get-organization-content-counts.use-case.js';
import { OrganizationDeletionStatesAdapter } from '../../../../infrastructure/adapters/organization/organization-deletion-states.adapter.js';
import { OrganizationDeletedOrganizations } from '../../../../infrastructure/adapters/organization/organization-deleted-organizations.adapter.js';
import { SqlOrganizationContentCounter } from '../../../../infrastructure/persistence/drizzle/repositories/counts/sql-organization-content-counter.repository.js';
import { SqlOrganizationDataEraser } from '../../../../infrastructure/persistence/drizzle/repositories/erasure/sql-organization-data-eraser.repository.js';
import { ORGANIZATION_DELETION_UNIT_OF_WORK } from '../../../tokens/deletion/organization-deletion-unit-of-work.token.js';

/**
 * The queues whose waiting jobs the erasure removes: every declared queue but the erasure's own,
 * with their dead-letter queues.
 */
const erasedQueues: readonly string[] = jobQueues
  .map((queue) => queue.name)
  .filter((name: string) => name !== ERASE_ORGANIZATION_QUEUE)
  .flatMap((name: string) => [name, `${name}.dead-letter`]);

/**
 * Binds the use cases of the deletion events, the erasure, the recovery and the counts, on the unit
 * of work of the module.
 */
export const organizationDeletionProviders: readonly FactoryProvider[] = [
  {
    provide: ApplyOrganizationDeletionEvent,
    inject: [ORGANIZATION_DELETION_UNIT_OF_WORK],
    useFactory: (work: OrganizationDeletionUnitOfWork): ApplyOrganizationDeletionEvent =>
      new ApplyOrganizationDeletionEvent(work),
  },
  {
    provide: EraseOrganization,
    inject: [ORGANIZATION_DELETION_UNIT_OF_WORK, TenantTransactionRunner],
    useFactory: (
      work: OrganizationDeletionUnitOfWork,
      tenant: TenantTransactionRunner,
    ): EraseOrganization =>
      new EraseOrganization(
        work,
        new SqlOrganizationDataEraser(tenant, erasedQueues),
        () => new Date(),
      ),
  },
  {
    provide: RecoverDeletedOrganizations,
    inject: [ORGANIZATION_DELETION_UNIT_OF_WORK, CONFIG],
    useFactory: async (
      work: OrganizationDeletionUnitOfWork,
      config: AppConfig,
    ): Promise<RecoverDeletedOrganizations> => {
      const origin = config.ORGANIZATION_SERVICE_URL;
      const privateJwk = config.TASK_SERVICE_INTERNAL_TOKEN_PRIVATE_JWK;
      const connection =
        origin === undefined || privateJwk === undefined
          ? null
          : {
              origin,
              signer: await InternalTokenSigner.create({ issuer: 'task-service', privateJwk }),
            };
      return new RecoverDeletedOrganizations(
        work,
        new OrganizationDeletedOrganizations(connection),
        new OrganizationDeletionStatesAdapter(connection),
        () => new Date(),
      );
    },
  },
  {
    provide: GetOrganizationContentCounts,
    inject: [TenantTransactionRunner, FindOrganizationMember],
    useFactory: (
      tenant: TenantTransactionRunner,
      members: FindOrganizationMember,
    ): GetOrganizationContentCounts =>
      new GetOrganizationContentCounts(new SqlOrganizationContentCounter(tenant), {
        find: (organizationId: string, userId: string) =>
          members.execute({ organizationId, userId, lock: false }),
      }),
  },
];
