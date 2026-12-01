import type { Membership } from '../../../../../domain/aggregates/membership/membership.aggregate.js';
import type { ListActiveMembersInput } from '../../../../use-cases/queries/membership/list-active-members/list-active-members.input.js';
import type { ListActiveMembersOutput } from '../../../../use-cases/queries/membership/list-active-members/list-active-members.output.js';

/**
 * Interface MembershipRepository
 *
 * @description
 * The copy of the memberships, bound to the tenant transaction of a unit of work: row-level
 * security limits it to the organization of the context, and every method names that organization
 * again.
 */
export interface MembershipRepository {
  // #region Methods
  /**
   * Method lock
   *
   * @description
   * Loads a membership by its organization and its id and locks it until the end of the
   * transaction.
   *
   * @param {string} organizationId - The organization of the event.
   * @param {string} id - The `memberId`.
   * @returns {Promise<Membership | null>} The membership, or `null` when this service has not seen it.
   */
  lock(organizationId: string, id: string): Promise<Membership | null>;

  /**
   * Method insertIfAbsent
   *
   * @description
   * Stores a membership seen for the first time, unless a concurrent transaction stored it first.
   *
   * @param {Membership} membership - The new copy.
   * @returns {Promise<boolean>} Whether it was inserted; `false` when the organization already holds
   * that id.
   */
  insertIfAbsent(membership: Membership): Promise<boolean>;

  /**
   * Method update
   *
   * @description
   * Writes the role, the version and the removal of a membership locked by `lock`.
   *
   * @param {Membership} membership - The membership after the change.
   * @returns {Promise<void>} Resolves once written.
   */
  update(membership: Membership): Promise<void>;

  /**
   * Method listActiveByUser
   *
   * @description
   * The active memberships of an account in an organization: one, or two for the time a removal
   * and a new join of the same person cross, in a stable order.
   *
   * @param {string} organizationId - The organization.
   * @param {string} userId - The account.
   * @param {boolean} lock - Whether to lock them `FOR SHARE` until the end of the transaction.
   * @returns {Promise<Membership[]>} The memberships, empty when the account is not a member.
   */
  listActiveByUser(organizationId: string, userId: string, lock: boolean): Promise<Membership[]>;

  /** Reads active memberships for several users, optionally holding them in stable user order. */
  listActiveByUsers(
    organizationId: string,
    userIds: readonly string[],
    lock: boolean,
  ): Promise<Membership[]>;

  /** Pages current accounts, selecting a least-privileged membership before applying the audience. */
  listActivePage(input: ListActiveMembersInput): Promise<readonly ListActiveMembersOutput[]>;

  /**
   * Method lockOwnership
   *
   * @description
   * Takes the ownership lock of an organization for the rest of the transaction: a transaction
   * advisory lock on `task-service:owner:<organization in lower case>`. Every write of the copy
   * takes it before its row lock, and every handover of spaces to the owner takes it before it
   * reads the owner, so no write can change or remove the owner between that read and the
   * handover's commit. Reentrant within one transaction.
   *
   * @param {string} organizationId - The organization, in either case.
   * @returns {Promise<void>} Resolves once the lock is held.
   * @throws {Error} When the lock timeout of the role elapses first.
   */
  lockOwnership(organizationId: string): Promise<void>;

  /**
   * Method findActiveOwner
   *
   * @description
   * The only active membership with the role `owner` of an organization. organization-service
   * keeps one owner, but the copy can hold two for a while when transfers of ownership arrive out
   * of order (A to B, then B to C, delivered in reverse): no answer then, rather than one that may
   * be stale.
   *
   * @param {string} organizationId - The organization.
   * @returns {Promise<Membership | null>} The membership of the owner, or `null` while the copy
   * holds none (its `member.joined.v1` has not arrived) or more than one.
   */
  findActiveOwner(organizationId: string): Promise<Membership | null>;
  // #endregion
}
