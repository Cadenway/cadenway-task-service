/**
 * The membership copy of task-service, the only source of who is a member and with which role
 * (decision 4 of the P3a plan); reads join the caller's tenant transaction.
 */
export interface ImportMembers {
  // #region Methods
  /** The role of one account, `null` when not a current member; locked `FOR SHARE` when asked. */
  roleOf(
    organizationId: string,
    userId: string,
    lock: boolean,
  ): Promise<'owner' | 'admin' | 'member' | 'guest' | null>;

  /**
   * The role of each account, `null` for one that is not a current member, locked `FOR SHARE`.
   *
   * @throws {ImportWriteFailure} `membership-unavailable` when the state cannot be read.
   */
  rolesOf(
    organizationId: string,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, 'owner' | 'admin' | 'member' | 'guest' | null>>;
  // #endregion
}
