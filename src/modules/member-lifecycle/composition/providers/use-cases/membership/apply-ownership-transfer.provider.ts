import type { FactoryProvider } from '@nestjs/common';

import type { MembershipCopy } from '../../../../application/ports/outbound/members/membership/membership-copy.port.js';
import type { PrivateSpaceHandover } from '../../../../application/ports/outbound/spaces/space/private-space-handover.port.js';
import type { MemberEventUnitOfWork } from '../../../../application/ports/outbound/transactions/membership/member-event-unit-of-work.port.js';
import { ApplyOwnershipTransfer } from '../../../../application/use-cases/commands/membership/apply-ownership-transfer/apply-ownership-transfer.use-case.js';
import { MEMBER_EVENT_UNIT_OF_WORK } from '../../../tokens/membership/member-event-unit-of-work.token.js';
import { MEMBERSHIP_COPY } from '../../../tokens/membership/membership-copy.token.js';
import { PRIVATE_SPACE_HANDOVER } from '../../../tokens/space/private-space-handover.token.js';

/**
 * Constant applyOwnershipTransferProvider
 *
 * @description
 * Builds `ApplyOwnershipTransfer` on the unit of work, the copy of the memberships and the
 * handover of the spaces awaiting an owner, the ports `ApplyMemberEvent` uses.
 *
 * @type {FactoryProvider<ApplyOwnershipTransfer>}
 */
export const applyOwnershipTransferProvider: FactoryProvider<ApplyOwnershipTransfer> = {
  provide: ApplyOwnershipTransfer,
  inject: [MEMBER_EVENT_UNIT_OF_WORK, MEMBERSHIP_COPY, PRIVATE_SPACE_HANDOVER],
  useFactory: (
    unitOfWork: MemberEventUnitOfWork,
    memberships: MembershipCopy,
    spaces: PrivateSpaceHandover,
  ): ApplyOwnershipTransfer => new ApplyOwnershipTransfer(unitOfWork, memberships, spaces),
};
