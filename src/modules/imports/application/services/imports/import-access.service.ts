import { ImportRefusal } from '../../models/imports/import-refusal.model.js';
import type { ImportMembers } from '../../ports/outbound/members/imports/import-members.port.js';

/**
 * Checks the person behind a request in the membership copy, locked until the commit for a write: a person
 * the copy does not hold answers `organization.not-found`; a guest may read imports but not
 * import ("Every member but the guests may import", `openapi/public/imports.yaml`).
 */
export class ImportAccess {
  // #region Constructor
  /** Binds the membership copy. */
  public constructor(private readonly members: ImportMembers) {}
  // #endregion

  // #region Methods
  /**
   * Returns the person's role.
   *
   * @throws {ImportRefusal} `organization-not-found`, or `role-forbidden` for a guest's write.
   */
  public async require(
    organizationId: string,
    userId: string,
    write: boolean,
  ): Promise<'owner' | 'admin' | 'member' | 'guest'> {
    const role = await this.members.roleOf(organizationId, userId, write);
    if (role === null) throw new ImportRefusal({ reason: 'organization-not-found' });
    if (write && role === 'guest') throw new ImportRefusal({ reason: 'role-forbidden' });
    return role;
  }
  // #endregion
}
