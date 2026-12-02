import type { OrganizationContentCounts } from '../../../../models/counts/organization-content-counts.model.js';
import { OrganizationCountsRefusal } from '../../../../models/counts/organization-counts-refusal.model.js';
import type { OrganizationCountsMembers } from '../../../../ports/outbound/members/counts/organization-counts-members.port.js';
import type { OrganizationContentCounter } from '../../../../ports/outbound/persistence/counts/organization-content-counter.port.js';
import type { GetOrganizationContentCountsInput } from './get-organization-content-counts.input.js';

/**
 * Class GetOrganizationContentCounts
 *
 * @description
 * `getOrganizationCountsInternal` (`openapi/internal/task-service.yaml`): counts, in one read of the
 * tenant of the token, the spaces and tasks the deletion of the organization removes, for the
 * deletion impact the API gateway composes. Owner only, from task-service's own copy of the
 * memberships: a non-member is refused as `organization-not-found`, any other role as
 * `role-forbidden`. The counts cover the whole organization, whatever the actor sees.
 */
export class GetOrganizationContentCounts {
  // #region Constructor
  /** Takes the counter and the copy of the memberships. */
  public constructor(
    private readonly counter: OrganizationContentCounter,
    private readonly members: OrganizationCountsMembers,
  ) {}
  // #endregion

  // #region Methods
  /** Checks the owner, then counts in the same snapshot. */
  public execute(input: GetOrganizationContentCountsInput): Promise<OrganizationContentCounts> {
    return this.counter.read(async (count: () => Promise<OrganizationContentCounts>) => {
      const membership = await this.members.find(input.organizationId, input.actorUserId);
      if (membership === null) throw new OrganizationCountsRefusal('organization-not-found');
      if (membership.role !== 'owner') throw new OrganizationCountsRefusal('role-forbidden');
      return count();
    });
  }
  // #endregion
}
