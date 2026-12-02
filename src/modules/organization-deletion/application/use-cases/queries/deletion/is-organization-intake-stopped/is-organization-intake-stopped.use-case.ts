import type { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import type { OrganizationDeletionStore } from '../../../../models/transactions/organization-deletion-store.model.js';
import type { OrganizationDeletionUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-deletion-unit-of-work.port.js';
import type { IsOrganizationIntakeStoppedInput } from './is-organization-intake-stopped.input.js';

/**
 * Class IsOrganizationIntakeStopped
 *
 * @description
 * Whether the public intake forms of the organization refuse their applicants: from the
 * application of `organization.deletion-scheduled.v1` until a newer
 * `organization.deletion-cancelled.v1`, and for good from `organization.deleted.v1` (the
 * `x-consumers` entry of task-service in `asyncapi/organization-service.yaml`). It reads in a
 * short read-only system transaction of its own, since the applicant has no organization before
 * the key resolves, so it must run outside any transaction.
 */
export class IsOrganizationIntakeStopped {
  // #region Constructor
  /** Takes the unit of work of the deletion state. */
  public constructor(private readonly work: OrganizationDeletionUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Reads the intake state of the organization. */
  public execute(input: IsOrganizationIntakeStoppedInput): Promise<boolean> {
    return this.work.inSystem(async (store: OrganizationDeletionStore): Promise<boolean> => {
      const state: OrganizationDeletion | null = await store.deletions.find(
        input.organizationId,
        'none',
      );
      return state?.snapshot.intakeStopped === true;
    }, true);
  }
  // #endregion
}
