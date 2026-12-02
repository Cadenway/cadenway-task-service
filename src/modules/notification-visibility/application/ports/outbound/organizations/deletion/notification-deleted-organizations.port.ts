/**
 * The tombstones of the organizations deleted for good, owned by notification-visibility and bound
 * to the public operation `IsOrganizationDeleted` of organization-deletion: a request of an
 * organization after `organization.deleted.v1` is dropped, so no decision is written after the
 * erasure.
 */
export interface NotificationDeletedOrganizations {
  // #region Methods
  /**
   * Whether the organization has a tombstone, read in the open tenant transaction under the shared
   * deletion lock of the organization, held until its commit.
   */
  isDeleted(organizationId: string): Promise<boolean>;
  // #endregion
}
