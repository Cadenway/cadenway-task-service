import type { FactoryProvider } from '@nestjs/common';

import { FindOrganizationMember } from '../../../../../organization-members/public/membership/find-organization-member.js';
import { FindOrganizationOwner } from '../../../../../organization-members/public/membership/find-organization-owner.js';
import { LockOrganizationOwnership } from '../../../../../organization-members/public/membership/lock-organization-ownership.js';
import type { MemberDirectory } from '../../../../application/ports/outbound/members/membership/member-directory.port.js';
import { OrganizationMembersMemberDirectory } from '../../../../infrastructure/adapters/organization-members/organization-members-member-directory.adapter.js';
import { MEMBER_DIRECTORY } from '../../../tokens/membership/member-directory.token.js';

/**
 * Constant memberDirectoryProvider
 *
 * @description
 * Binds the `MemberDirectory` port to the readings and the ownership lock `OrganizationMembersModule`
 * exports, which join the tenant transaction of the calling use case.
 *
 * @type {FactoryProvider<MemberDirectory>}
 */
export const memberDirectoryProvider: FactoryProvider<MemberDirectory> = {
  provide: MEMBER_DIRECTORY,
  inject: [FindOrganizationMember, FindOrganizationOwner, LockOrganizationOwnership],
  useFactory: (
    findMember: FindOrganizationMember,
    findOwner: FindOrganizationOwner,
    ownershipLock: LockOrganizationOwnership,
  ): MemberDirectory =>
    new OrganizationMembersMemberDirectory(findMember, findOwner, ownershipLock),
};
