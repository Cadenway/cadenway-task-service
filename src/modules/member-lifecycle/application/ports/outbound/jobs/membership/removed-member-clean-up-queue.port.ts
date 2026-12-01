import type { OwnerHandoverTrigger } from '../../../../models/clean-up/owner-handover-trigger.model.js';

/**
 * Interface RemovedMemberCleanUpQueue
 *
 * @description
 * The durable job that cleans up after a member who left an organization (their private spaces,
 * then their assignments), enqueued in the tenant transaction of the removal: the job exists if
 * and only if the transaction commits, and runs in the organization of that transaction.
 */
export interface RemovedMemberCleanUpQueue {
  // #region Methods
  /**
   * Method enqueue
   *
   * @description
   * Enqueues the clean-up of one removal once: enqueuing the same membership at the same version
   * again while its first job is kept does nothing. The organization is the one of the
   * transaction; it is not a parameter, so it cannot differ from it.
   *
   * @param {string} userId - The account of the member who left.
   * @param {string} memberId - The membership that ended.
   * @param {number} membershipVersion - Its version after the removal.
   * @returns {Promise<boolean>} `true` when a job was enqueued, `false` for a duplicate.
   * @throws {Error} When the insert fails: the transaction rolls back.
   */
  enqueue(userId: string, memberId: string, membershipVersion: number): Promise<boolean>;

  /**
   * Method enqueueOwnerHandover
   *
   * @description
   * Enqueues an owner-handover job on the same queue, in the organization of the transaction: the
   * job hands the spaces awaiting an owner to the owner after the commit, batch after batch. Its
   * occurrence follows the trigger (`OwnerHandoverTrigger`).
   *
   * @param {OwnerHandoverTrigger} trigger - Why the job is enqueued.
   * @returns {Promise<void>} Resolves once enqueued, or once found already enqueued.
   * @throws {Error} When the insert fails: the transaction rolls back.
   */
  enqueueOwnerHandover(trigger: OwnerHandoverTrigger): Promise<void>;
  // #endregion
}
