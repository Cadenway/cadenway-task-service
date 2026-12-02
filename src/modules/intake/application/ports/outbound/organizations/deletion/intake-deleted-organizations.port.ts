/**
 * The tombstones of the organizations deleted for good, owned by intake and bound to the public
 * operation `IsOrganizationDeleted` of organization-deletion: every event of an organization after
 * `organization.deleted.v1` is dropped ("Ordering of the deletion events" of
 * `asyncapi/organization-service.yaml`), so a late Storage fact never writes after the erasure.
 */
export interface IntakeDeletedOrganizations {
  // #region Methods
  /**
   * Whether the organization has a tombstone, read in the open tenant transaction under the shared
   * deletion lock of the organization, held until its commit.
   */
  isDeleted(organizationId: string): Promise<boolean>;
  // #endregion
}
