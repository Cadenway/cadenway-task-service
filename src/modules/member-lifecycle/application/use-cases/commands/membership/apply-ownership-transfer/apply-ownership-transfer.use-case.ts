import type { OwnershipTransferMembership } from '../../../../models/membership/ownership-transfer-membership.model.js';
import type { MembershipCopy } from '../../../../ports/outbound/members/membership/membership-copy.port.js';
import type { PrivateSpaceHandover } from '../../../../ports/outbound/spaces/space/private-space-handover.port.js';
import type { MemberEventUnitOfWork } from '../../../../ports/outbound/transactions/membership/member-event-unit-of-work.port.js';
import type { ApplyMemberEventInput } from '../apply-member-event/apply-member-event.input.js';
import type { ApplyOwnershipTransferInput } from './apply-ownership-transfer.input.js';

/**
 * Function roleChange
 *
 * @description
 * The `member.role-changed.v1` of one membership of the transfer, at its `membershipVersion`.
 *
 * @param {ApplyOwnershipTransferInput} input - The transfer.
 * @param {OwnershipTransferMembership} membership - One of its two memberships.
 * @param {'owner' | 'admin'} role - The role after the transfer.
 * @returns {ApplyMemberEventInput} The role change to apply to the copy.
 */
function roleChange(
  input: ApplyOwnershipTransferInput,
  membership: OwnershipTransferMembership,
  role: 'owner' | 'admin',
): ApplyMemberEventInput {
  return {
    kind: 'role-changed',
    memberId: membership.memberId,
    organizationId: input.organizationId,
    userId: membership.userId,
    role,
    version: membership.membershipVersion,
    occurredAt: input.occurredAt,
  };
}

/**
 * Class ApplyOwnershipTransfer
 *
 * @description
 * Applies an `organization.ownership-transferred.v1` of organization-service: the membership of
 * the new owner becomes `owner` and the one of the previous owner `admin`, each exactly as a
 * `member.role-changed.v1` of its `membershipVersion` would ("Ownership transferred" of
 * `asyncapi/organization-service.yaml`). The copy orders each by its version: an older or equal
 * version changes nothing, a removed membership stays removed, and a membership the copy has not
 * seen yet is created with the role of the transfer.
 *
 * It owns its tenant transaction through `MemberEventUnitOfWork`, which joins the one the
 * deduplicator of the kit opened for the organization of the event: both role changes, the
 * handover of the spaces awaiting an owner and the processed event id commit together, or none
 * does and the kit redelivers the event. Every effect is idempotent, so a redelivery the
 * deduplicator did not catch is harmless.
 */
export class ApplyOwnershipTransfer {
  // #region Properties
  /**
   * Property unitOfWork
   *
   * @description
   * The tenant transaction of the event, joined to the one of the deduplicator.
   *
   * @type {MemberEventUnitOfWork}
   * @readonly
   */
  private readonly unitOfWork: MemberEventUnitOfWork;

  /**
   * Property memberships
   *
   * @description
   * The copy of the memberships.
   *
   * @type {MembershipCopy}
   * @readonly
   */
  private readonly memberships: MembershipCopy;

  /**
   * Property spaces
   *
   * @description
   * The handover of the spaces awaiting an owner.
   *
   * @type {PrivateSpaceHandover}
   * @readonly
   */
  private readonly spaces: PrivateSpaceHandover;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Takes the unit of work and the two outbound ports.
   *
   * @param {MemberEventUnitOfWork} unitOfWork - The tenant transaction of the event.
   * @param {MembershipCopy} memberships - The copy of the memberships.
   * @param {PrivateSpaceHandover} spaces - The handover of the spaces awaiting an owner.
   * @constructor
   */
  public constructor(
    unitOfWork: MemberEventUnitOfWork,
    memberships: MembershipCopy,
    spaces: PrivateSpaceHandover,
  ) {
    this.unitOfWork = unitOfWork;
    this.memberships = memberships;
    this.spaces = spaces;
  }
  // #endregion

  // #region Methods
  /**
   * Method execute
   *
   * @description
   * Applies both role changes to the copy, in the order of their `memberId`, so that two transfers
   * of the same organization handled at once lock the two rows in the same order and never wait on
   * each other in a cycle. Then hands the spaces awaiting an owner to the owner the copy now holds,
   * as a role change that gives the role `owner` does.
   *
   * @param {ApplyOwnershipTransferInput} input - The transfer.
   * @returns {Promise<void>} Resolves once both changes are applied.
   * @throws {Error} When the copy refuses a change (a membership that names another account than
   * the stored one) or the database fails: the transaction rolls back, neither change stays, and
   * the kit redelivers the event on the schedule of the module.
   */
  public async execute(input: ApplyOwnershipTransferInput): Promise<void> {
    const changes: readonly ApplyMemberEventInput[] = [
      roleChange(input, input.newOwner, 'owner'),
      roleChange(input, input.previousOwner, 'admin'),
    ].sort((left: ApplyMemberEventInput, right: ApplyMemberEventInput): number =>
      left.memberId < right.memberId ? -1 : left.memberId > right.memberId ? 1 : 0,
    );
    await this.unitOfWork.run(async (): Promise<void> => {
      for (const change of changes) {
        await this.memberships.apply(change);
      }
      await this.spaces.handOverAwaiting(input.organizationId);
    });
  }
  // #endregion
}
