import type { OwnershipTransferMembership } from '../../../../models/membership/ownership-transfer-membership.model.js';

/**
 * Interface ApplyOwnershipTransferInput
 *
 * @description
 * An `organization.ownership-transferred.v1` of organization-service
 * (`asyncapi/organization-service.yaml`), validated against its AsyncAPI schema by the consumer of
 * the kit and mapped by the handler, its ids in lower case. The new owner becomes `owner` and the
 * previous owner `admin`: the contract fixes both roles.
 */
export interface ApplyOwnershipTransferInput {
  // #region Properties
  /**
   * Property organizationId
   *
   * @description
   * Organization of the transfer, the organization of the event envelope.
   *
   * @type {string}
   * @readonly
   */
  readonly organizationId: string;

  /**
   * Property transferId
   *
   * @description
   * Id of the transfer, the occurrence of its owner-handover job.
   *
   * @type {string}
   * @readonly
   */
  readonly transferId: string;

  /**
   * Property newOwner
   *
   * @description
   * The membership that became the owner, from `admin` or `member`.
   *
   * @type {OwnershipTransferMembership}
   * @readonly
   */
  readonly newOwner: OwnershipTransferMembership;

  /**
   * Property previousOwner
   *
   * @description
   * The membership that was the owner, now `admin`.
   *
   * @type {OwnershipTransferMembership}
   * @readonly
   */
  readonly previousOwner: OwnershipTransferMembership;

  /**
   * Property occurredAt
   *
   * @description
   * When organization-service committed the transfer.
   *
   * @type {Date}
   * @readonly
   */
  readonly occurredAt: Date;
  // #endregion
}
