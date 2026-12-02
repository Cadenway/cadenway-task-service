import { Module } from '@nestjs/common';

import { OrganizationMembersModule } from '../organization-members/organization-members.module.js';
import { organizationDeletionHandlerProviders } from './composition/providers/adapters/deletion/organization-deletion-handlers.provider.js';
import { organizationDeletionUnitOfWorkProvider } from './composition/providers/adapters/deletion/organization-deletion-unit-of-work.provider.js';
import { organizationDeletionProviders } from './composition/providers/use-cases/deletion/organization-deletion.provider.js';
import { OrganizationCountsController } from './presentation/http/controllers/counts/organization-counts.controller.js';

/**
 * Class OrganizationDeletionModule
 *
 * @description
 * Composition root of what task-service does when organization-service deletes an organization:
 * the consumers of the three deletion events (behind `TASK_ORGANIZATION_DELETION_ENABLED`), the
 * deletion state they keep by `deletionSequence` with the tombstone, the erasure worker of every
 * tenant table, the recovery of missed deletions from the tombstone export, and the counts of
 * `GET /internal/v1/organizations/current/counts`. It exports nothing:
 * `OrganizationDeletionStateModule` gives the state to the member lifecycle and to intake, on a
 * unit of work of its own over the same tables.
 */
@Module({
  imports: [OrganizationMembersModule],
  controllers: [OrganizationCountsController],
  providers: [
    organizationDeletionUnitOfWorkProvider,
    ...organizationDeletionProviders,
    ...organizationDeletionHandlerProviders,
  ],
})
export class OrganizationDeletionModule {}
