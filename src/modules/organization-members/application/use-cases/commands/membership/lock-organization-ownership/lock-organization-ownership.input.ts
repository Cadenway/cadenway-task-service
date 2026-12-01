/**
 * Interface LockOrganizationOwnershipInput
 *
 * @description
 * The organization whose ownership lock the caller's transaction takes.
 */
export interface LockOrganizationOwnershipInput {
  // #region Properties
  /**
   * Property organizationId
   *
   * @description
   * The organization of the caller's verified context or event, in either case.
   *
   * @type {string}
   * @readonly
   */
  readonly organizationId: string;
  // #endregion
}
