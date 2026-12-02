import { Module } from '@nestjs/common';

import type { OrganizationDeletionUnitOfWork } from '../../application/ports/outbound/transactions/deletion/organization-deletion-unit-of-work.port.js';
import { IsOrganizationDeleted } from '../../public/deletion/is-organization-deleted.js';
import { IsOrganizationIntakeStopped } from '../../public/deletion/is-organization-intake-stopped.js';
import { organizationDeletionUnitOfWorkProvider } from '../providers/adapters/deletion/organization-deletion-unit-of-work.provider.js';
import { ORGANIZATION_DELETION_UNIT_OF_WORK } from '../tokens/deletion/organization-deletion-unit-of-work.token.js';

/**
 * Supplies the deletion state to the modules that read it (the member lifecycle, intake) without
 * the consumers, workers and routes of the module, so the offline membership rebuild, which runs
 * neither, can import it too.
 */
@Module({
  providers: [
    organizationDeletionUnitOfWorkProvider,
    {
      provide: IsOrganizationDeleted,
      inject: [ORGANIZATION_DELETION_UNIT_OF_WORK],
      useFactory: (work: OrganizationDeletionUnitOfWork): IsOrganizationDeleted =>
        new IsOrganizationDeleted(work),
    },
    {
      provide: IsOrganizationIntakeStopped,
      inject: [ORGANIZATION_DELETION_UNIT_OF_WORK],
      useFactory: (work: OrganizationDeletionUnitOfWork): IsOrganizationIntakeStopped =>
        new IsOrganizationIntakeStopped(work),
    },
  ],
  exports: [IsOrganizationDeleted, IsOrganizationIntakeStopped],
})
export class OrganizationDeletionStateModule {}
