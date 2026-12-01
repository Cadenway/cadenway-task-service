import type { MembershipRepository } from '../../../../ports/outbound/persistence/membership/membership-repository.port.js';
import type { MembershipsUnitOfWork } from '../../../../ports/outbound/transactions/membership/memberships-unit-of-work.port.js';
import type { LockOrganizationOwnershipInput } from './lock-organization-ownership.input.js';

/**
 * Class LockOrganizationOwnership
 *
 * @description
 * Takes the ownership lock of an organization in the caller's tenant transaction, which `run`
 * joins, until that transaction ends: the lock every write of the copy of the memberships takes
 * first (`ApplyMembershipChange`). A caller that hands spaces over to the owner of the
 * organization, or marks them awaiting one, takes it before it reads the owner, so no join, role
 * change, removal or transfer of ownership commits between that read and its own commit. Called
 * outside a transaction, it would release the lock at once: callers run it inside theirs.
 */
export class LockOrganizationOwnership {
  // #region Properties
  /**
   * Property unitOfWork
   *
   * @description
   * The tenant transaction of the caller, joined.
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
   * @param {MembershipsUnitOfWork} unitOfWork - The tenant transaction of the caller.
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
   * Takes the lock, waiting for the transaction that holds it.
   *
   * @param {LockOrganizationOwnershipInput} input - The organization.
   * @returns {Promise<void>} Resolves once the lock is held.
   * @throws {Error} When the lock timeout of the role elapses first: the caller's transaction
   * rolls back.
   */
  public async execute(input: LockOrganizationOwnershipInput): Promise<void> {
    await this.unitOfWork.run((memberships: MembershipRepository): Promise<void> =>
      memberships.lockOwnership(input.organizationId),
    );
  }
  // #endregion
}
