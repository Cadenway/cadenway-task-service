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
 * `x-consumers` entry of task-service in `asyncapi/organization-service.yaml`).
 *
 * It joins the open tenant transaction of the caller, the one that writes the submission or the
 * attachment decision, and takes the deletion lock of the organization shared until its commit
 * before reading: a scheduling or a final deletion committing meanwhile waits for that write, or
 * the write waits for it and reads the stopped intake. A repeatable-read caller took its snapshot
 * before the wait and may read the state before it; such a caller only reads.
 */
export class IsOrganizationIntakeStopped {
  // #region Constructor
  /** Takes the unit of work of the deletion state. */
  public constructor(private readonly work: OrganizationDeletionUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Reads the intake state of the organization in the caller's transaction. */
  public execute(input: IsOrganizationIntakeStoppedInput): Promise<boolean> {
    return this.work.inTenant(async (store: OrganizationDeletionStore): Promise<boolean> => {
      const state: OrganizationDeletion | null = await store.deletions.find(
        input.organizationId,
        'shared',
      );
      return state?.snapshot.intakeStopped === true;
    });
  }
  // #endregion
}
