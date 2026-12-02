import type { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import type { OrganizationDeletionStore } from '../../../../models/transactions/organization-deletion-store.model.js';
import type { OrganizationDeletionUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-deletion-unit-of-work.port.js';
import type { IsOrganizationDeletedInput } from './is-organization-deleted.input.js';

/**
 * Class IsOrganizationDeleted
 *
 * @description
 * Whether the organization has a tombstone, for a consumer that must drop every event of it after
 * `organization.deleted.v1` ("Ordering of the deletion events" of
 * `asyncapi/organization-service.yaml`). It joins the open tenant transaction of the caller (the
 * deduplication transaction of a member event, read committed) and takes the deletion lock of the
 * organization shared until its commit before reading: a final deletion committing meanwhile
 * waits for it, and its erasure then removes what the event wrote, or the event waits for the
 * deletion and reads its tombstone. Always `false` while no deletion event reached the
 * organization.
 */
export class IsOrganizationDeleted {
  // #region Constructor
  /** Takes the unit of work of the deletion state. */
  public constructor(private readonly work: OrganizationDeletionUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Reads the tombstone in the caller's transaction. */
  public execute(input: IsOrganizationDeletedInput): Promise<boolean> {
    return this.work.inTenant(async (store: OrganizationDeletionStore): Promise<boolean> => {
      const state: OrganizationDeletion | null = await store.deletions.find(
        input.organizationId,
        'shared',
      );
      return state?.isDeleted() === true;
    });
  }
  // #endregion
}
