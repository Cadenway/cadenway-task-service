import { Membership } from '../../../../../domain/aggregates/membership/membership.aggregate.js';
import type { MembershipRepository } from '../../../../ports/outbound/persistence/membership/membership-repository.port.js';
import type { MembershipsUnitOfWork } from '../../../../ports/outbound/transactions/membership/memberships-unit-of-work.port.js';
import type { ApplyMembershipChangeInput } from './apply-membership-change.input.js';

/**
 * Class ApplyMembershipChange
 *
 * @description
 * Applies a `member.joined.v1`, `member.role-changed.v1` or `member.removed.v1` to the copy of the
 * memberships, by the version of the membership (`Membership.apply`). Idempotent: an event applied
 * twice, or older than the copy, changes nothing, so a redelivery the deduplicator of the kit did
 * not catch is harmless. It runs in the tenant transaction of the organization of the event, which
 * the deduplicator opened and records the event id in: the copy and the processed id commit
 * together, or neither does and the event is redelivered. Two events of a new membership handled
 * at once both try to insert it; the second waits for the first to commit, then applies itself on
 * the stored copy.
 *
 * Every change first takes the ownership lock of the organization (`lockOwnership`), before any
 * row lock: a join, a role change, a removal or a transfer can change who owns the organization
 * or end a membership, and a handover of spaces to the owner holds the same lock from its read of
 * the owner to its commit. A change therefore waits for a handover in progress, and a handover
 * waits for a change in progress and then reads the owner after it.
 */
export class ApplyMembershipChange {
  // #region Properties
  /**
   * Property unitOfWork
   *
   * @description
   * The tenant transaction of the event.
   *
   * @type {MembershipsUnitOfWork}
   * @readonly
   */
  private readonly unitOfWork: MembershipsUnitOfWork;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Takes the transaction port.
   *
   * @param {MembershipsUnitOfWork} unitOfWork - The tenant transaction of the event.
   * @constructor
   */
  public constructor(unitOfWork: MembershipsUnitOfWork) {
    this.unitOfWork = unitOfWork;
  }
  // #endregion

  // #region Methods
  /**
   * Method execute
   *
   * @description
   * Applies the event.
   *
   * @param {ApplyMembershipChangeInput} input - The member event.
   * @returns {Promise<void>} Resolves once applied, or at once when it changes nothing.
   * @throws {MembershipMismatchError} When a join or a role change names another account than the
   * stored membership: the kit redelivers it on the schedule of the member-lifecycle module, then
   * keeps it as a dead letter.
   * @throws {InvalidMembershipStateError} When the version is not a positive integer.
   */
  public async execute(input: ApplyMembershipChangeInput): Promise<void> {
    await this.unitOfWork.run(async (memberships: MembershipRepository): Promise<void> => {
      await memberships.lockOwnership(input.organizationId);
      const stored: Membership | null = await memberships.lock(
        input.organizationId,
        input.memberId,
      );
      if (stored === null && (await memberships.insertIfAbsent(Membership.begin(input)))) {
        return;
      }
      const current: Membership | null =
        stored ?? (await memberships.lock(input.organizationId, input.memberId));
      if (current === null) {
        // Inserted by a concurrent transaction of the same organization, which committed before the
        // insert returned, yet unreadable: the row was deleted, which nothing in this module does.
        throw new Error('The membership a concurrent event stored cannot be read back.');
      }
      const applied: Membership = current.apply(input);
      if (applied !== current) {
        await memberships.update(applied);
      }
    });
  }
  // #endregion
}
