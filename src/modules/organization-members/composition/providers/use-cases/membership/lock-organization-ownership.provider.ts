import type { FactoryProvider } from '@nestjs/common';

import type { MembershipsUnitOfWork } from '../../../../application/ports/outbound/transactions/membership/memberships-unit-of-work.port.js';
import { LockOrganizationOwnership } from '../../../../application/use-cases/commands/membership/lock-organization-ownership/lock-organization-ownership.use-case.js';
import { TENANT_UNIT_OF_WORK } from '../../../tokens/membership/tenant-unit-of-work.token.js';

/**
 * Constant lockOrganizationOwnershipProvider
 *
 * @description
 * Builds `LockOrganizationOwnership` on the tenant unit of work, which joins the caller's
 * transaction.
 *
 * @type {FactoryProvider<LockOrganizationOwnership>}
 */
export const lockOrganizationOwnershipProvider: FactoryProvider<LockOrganizationOwnership> = {
  provide: LockOrganizationOwnership,
  inject: [TENANT_UNIT_OF_WORK],
  useFactory: (unitOfWork: MembershipsUnitOfWork): LockOrganizationOwnership =>
    new LockOrganizationOwnership(unitOfWork),
};
