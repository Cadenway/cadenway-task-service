/** The role of an account in task-service's own copy of the memberships. */
export interface OrganizationCountsMembers {
  // #region Methods
  /** Reads the active membership in the open tenant transaction, `null` for a non-member. */
  find(
    organizationId: string,
    userId: string,
  ): Promise<{ readonly role: 'owner' | 'admin' | 'member' | 'guest' } | null>;
  // #endregion
}
