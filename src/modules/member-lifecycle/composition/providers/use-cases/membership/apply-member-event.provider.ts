import type { FactoryProvider } from '@nestjs/common';

import type { MembershipCopy } from '../../../../application/ports/outbound/members/membership/membership-copy.port.js';
import type { DeletedOrganizations } from '../../../../application/ports/outbound/organizations/deletion/deleted-organizations.port.js';
import type { MemberEventUnitOfWork } from '../../../../application/ports/outbound/transactions/membership/member-event-unit-of-work.port.js';
import { ApplyMemberEvent } from '../../../../application/use-cases/commands/membership/apply-member-event/apply-member-event.use-case.js';
import { MEMBER_EVENT_UNIT_OF_WORK } from '../../../tokens/membership/member-event-unit-of-work.token.js';
import { MEMBERSHIP_COPY } from '../../../tokens/membership/membership-copy.token.js';
import { DELETED_ORGANIZATIONS } from '../../../tokens/organization/deleted-organizations.token.js';

/**
 * Constant applyMemberEventProvider
 *
 * @description
 * Builds the use case of the member event handlers on the copy of the memberships and the unit of
 * work that enqueues the clean-up job of a removed member and the owner-handover job of a new
 * owner, which all join the tenant transaction the deduplicator of the kit opened for the
 * organization of the event.
 *
 * @type {FactoryProvider<ApplyMemberEvent>}
 */
export const applyMemberEventProvider: FactoryProvider<ApplyMemberEvent> = {
  provide: ApplyMemberEvent,
  inject: [MEMBER_EVENT_UNIT_OF_WORK, MEMBERSHIP_COPY, DELETED_ORGANIZATIONS],
  useFactory: (
    unitOfWork: MemberEventUnitOfWork,
    memberships: MembershipCopy,
    organizations: DeletedOrganizations,
  ): ApplyMemberEvent => new ApplyMemberEvent(unitOfWork, memberships, organizations),
};
