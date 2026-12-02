/** A refusal of the counts, which the HTTP adapter maps to its published problem code. */
export class OrganizationCountsRefusal extends Error {
  // #region Constructor
  /** Names the reason: an actor the copy does not hold as a member, or any role but `owner`. */
  public constructor(public readonly reason: 'organization-not-found' | 'role-forbidden') {
    super(`The organization counts were refused (${reason}).`);
  }
  // #endregion
}
