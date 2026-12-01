/**
 * Interface OwnershipTransferMembership
 *
 * @description
 * One of the two memberships an `organization.ownership-transferred.v1` changes, its ids in lower
 * case.
 */
export interface OwnershipTransferMembership {
  // #region Properties
  /**
   * Property memberId
   *
   * @description
   * Id organization-service gave the membership, the aggregate its version orders.
   *
   * @type {string}
   * @readonly
   */
  readonly memberId: string;

  /**
   * Property userId
   *
   * @description
   * Account of the member.
   *
   * @type {string}
   * @readonly
   */
  readonly userId: string;

  /**
   * Property membershipVersion
   *
   * @description
   * Version of this membership after the transfer, the version a `member.role-changed.v1` of the
   * same change would carry.
   *
   * @type {number}
   * @readonly
   */
  readonly membershipVersion: number;
  // #endregion
}
