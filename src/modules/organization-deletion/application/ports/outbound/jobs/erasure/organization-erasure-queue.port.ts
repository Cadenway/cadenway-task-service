/** Enqueues the erasure of a deleted organization in the transaction of its tombstone. */
export interface OrganizationErasureQueue {
  // #region Methods
  /**
   * Enqueues the erasure job of the organization, once while its job row is kept: a second call
   * inserts nothing. Resolves `true` when a job was inserted.
   */
  enqueue(organizationId: string): Promise<boolean>;
  // #endregion
}
