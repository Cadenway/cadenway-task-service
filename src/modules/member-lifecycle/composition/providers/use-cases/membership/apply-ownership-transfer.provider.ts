import type { FactoryProvider } from '@nestjs/common';

import type { MembershipCopy } from '../../../../application/ports/outbound/members/membership/membership-copy.port.js';
import type { DeletedOrganizations } from '../../../../application/ports/outbound/organizations/deletion/deleted-organizations.port.js';
import type { MemberEventUnitOfWork } from '../../../../application/ports/outbound/transactions/membership/member-event-unit-of-work.port.js';
import { ApplyOwnershipTransfer } from '../../../../application/use-cases/commands/membership/apply-ownership-transfer/apply-ownership-transfer.use-case.js';
import { MEMBER_EVENT_UNIT_OF_WORK } from '../../../tokens/membership/member-event-unit-of-work.token.js';
import { MEMBERSHIP_COPY } from '../../../tokens/membership/membership-copy.token.js';
import { DELETED_ORGANIZATIONS } from '../../../tokens/organization/deleted-organizations.token.js';

/**
 * Constant applyOwnershipTransferProvider
 *
 * @description
 * Builds `ApplyOwnershipTransfer` on the unit of work, which enqueues the owner-handover job, and
 * the copy of the memberships, the ports `ApplyMemberEvent` uses.
 *
 * @type {FactoryProvider<ApplyOwnershipTransfer>}
 */
export const applyOwnershipTransferProvider: FactoryProvider<ApplyOwnershipTransfer> = {
  provide: ApplyOwnershipTransfer,
  inject: [MEMBER_EVENT_UNIT_OF_WORK, MEMBERSHIP_COPY, DELETED_ORGANIZATIONS],
  useFactory: (
    unitOfWork: MemberEventUnitOfWork,
    memberships: MembershipCopy,
    organizations: DeletedOrganizations,
  ): ApplyOwnershipTransfer => new ApplyOwnershipTransfer(unitOfWork, memberships, organizations),
};
