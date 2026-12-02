import type { FindOrganizationMemberRoles } from '../../../../organization-members/public/membership/find-organization-member-roles.js';
import type { FindOrganizationMember } from '../../../../organization-members/public/membership/find-organization-member.js';
import type { ImportMembers } from '../../../application/ports/outbound/members/imports/import-members.port.js';

/**
 * `ImportMembers` on the membership copy of the organization-members module, joining the caller's
 * tenant transaction. A failure to read the roles of the mapped accounts answers `null`, so the
 * run fails closed with `membership-unavailable` and nothing written.
 */
export class OrganizationMembersImportMembers implements ImportMembers {
  // #region Constructor
  /** Binds the two public reads of the copy. */
  public constructor(
    private readonly member: Pick<FindOrganizationMember, 'execute'>,
    private readonly roles: Pick<FindOrganizationMemberRoles, 'execute'>,
  ) {}
  // #endregion

  // #region Methods
  /** The role of one account. */
  public async roleOf(
    organizationId: string,
    userId: string,
    lock: boolean,
  ): Promise<'owner' | 'admin' | 'member' | 'guest' | null> {
    return (await this.member.execute({ organizationId, userId, lock }))?.role ?? null;
  }

  /** The roles of several accounts, locked `FOR SHARE`. */
  public async rolesOf(
    organizationId: string,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, 'owner' | 'admin' | 'member' | 'guest' | null> | null> {
    if (userIds.length === 0) return new Map();
    try {
      const found = await this.roles.execute({ organizationId, userIds, lock: true });
      return new Map(found.map((entry) => [entry.userId, entry.role]));
    } catch {
      return null;
    }
  }
  // #endregion
}
