import type { DeletedOrganizationPage } from '../../../../models/recovery/deleted-organization-page.model.js';

/** The tombstone export of organization-service (`listDeletedOrganizationsInternal`). */
export interface DeletedOrganizationsSource {
  // #region Methods
  /** Whether the origin and the signing key of the export are configured. */
  isConfigured(): boolean;

  /**
   * Reads one page after `cursor` (`null` for the first) as the system actor `task-service`. Must
   * run outside any transaction.
   */
  page(cursor: string | null): Promise<DeletedOrganizationPage>;
  // #endregion
}
