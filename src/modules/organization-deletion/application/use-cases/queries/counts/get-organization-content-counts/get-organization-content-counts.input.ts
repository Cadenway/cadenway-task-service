/** The verified caller of `getOrganizationCountsInternal`. */
export interface GetOrganizationContentCountsInput {
  // #region Properties
  /** The organization of the internal token, in lower case. */
  readonly organizationId: string;

  /** The account of the `user` actor, in lower case. */
  readonly actorUserId: string;
  // #endregion
}
