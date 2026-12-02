import type { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';

/** The deletion states of the organizations, bound to the transaction of a unit of work. */
export interface OrganizationDeletionRepository {
  // #region Methods
  /**
   * Takes the deletion lock of the organization exclusively until the commit (a transaction-scoped
   * advisory lock, which holds even an organization no event reached yet), creates its initial row
   * when missing and locks it `FOR UPDATE`: deletion transitions of one organization apply one
   * after the other, and wait for, or are waited by, every shared holder.
   */
  lock(organizationId: string): Promise<OrganizationDeletion>;

  /**
   * Reads the state, `null` when no event reached the organization. With `shared`, for a writing
   * transaction only, takes the deletion lock of the organization shared until the commit, creates
   * the initial row when missing and holds it `FOR SHARE`, so a transition committing meanwhile
   * either waits for this transaction or is seen by the read; in repeatable read, a transition
   * committed after the snapshot fails the transaction with a serialization error to retry.
   */
  find(organizationId: string, lock: 'shared' | 'none'): Promise<OrganizationDeletion | null>;

  /** Writes a state read with `lock`. */
  save(state: OrganizationDeletion): Promise<void>;
  // #endregion
}
