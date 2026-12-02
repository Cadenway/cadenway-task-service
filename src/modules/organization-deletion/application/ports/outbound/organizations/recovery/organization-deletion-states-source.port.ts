import type { OrganizationDeletionStates } from '../../../../models/recovery/organization-deletion-states.model.js';
import type { PendingOrganizationDeletionPage } from '../../../../models/recovery/pending-organization-deletion-page.model.js';

/**
 * The reads of organization-service that reconcile the intake stops ("Reconciliation of the stops"
 * of `asyncapi/organization-service.yaml`): `listPendingOrganizationDeletionsInternal` and
 * `getOrganizationDeletionStatesInternal`, as the system actor `task-service`. Both must run
 * outside any transaction, and reject on any answer but a valid `200` (an error, a timeout, `404`
 * from a release that does not serve them yet, `503`).
 */
export interface OrganizationDeletionStatesSource {
  // #region Methods
  /** Reads one page of pending deletions after `cursor` (`null` for the first). */
  pendingPage(cursor: string | null): Promise<PendingOrganizationDeletionPage>;

  /** Reads the current deletion state of 1 to 100 organizations. */
  lookup(organizationIds: readonly string[]): Promise<OrganizationDeletionStates>;
  // #endregion
}
