/** A verified member and the space an import targets, optionally held until the caller commits. */
export interface ResolveImportSpaceInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The member's account. */
  readonly viewerUserId: string;

  /** The member's role in the organization, from the membership copy. */
  readonly viewerRole: 'owner' | 'admin' | 'member' | 'guest';

  /** The target space. */
  readonly spaceId: string;

  /** `true` to hold the space `FOR SHARE` until the caller's transaction ends. */
  readonly lock: boolean;
  // #endregion
}
