/**
 * Interface DeletedOrganizations
 *
 * @description
 * The tombstones of the organizations deleted for good, owned by this module and bound to the
 * public operation `IsOrganizationDeleted` of the organization-deletion module. Every event of an
 * organization after `organization.deleted.v1` is dropped ("Ordering of the deletion events" of
 * `asyncapi/organization-service.yaml`), so a late member event never brings back a membership the
 * erasure removed.
 */
export interface DeletedOrganizations {
  // #region Methods
  /**
   * Whether the organization has a tombstone, read in the tenant transaction of the event and held
   * until its commit.
   */
  isDeleted(organizationId: string): Promise<boolean>;
  // #endregion
}
