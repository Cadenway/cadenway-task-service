import type { OrganizationDeletionLookup } from '../../../domain/value-objects/deletion/organization-deletion-lookup.value-object.js';

/**
 * The answer of `POST /internal/v1/organization-deletion-states/lookup` of organization-service:
 * the current deletion state of each requested organization it knows, and the requested ids that
 * never named an organization. Every id is in lower case.
 */
export interface OrganizationDeletionStates {
  // #region Properties
  /** One state per known organization. */
  readonly items: readonly (OrganizationDeletionLookup & { readonly organizationId: string })[];

  /** The requested organizations organization-service does not know. */
  readonly unknown: readonly string[];
  // #endregion
}
