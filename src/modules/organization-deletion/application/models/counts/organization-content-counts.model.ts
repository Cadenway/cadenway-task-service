/** What the deletion of an organization removes in task-service (`OrganizationContentCounts`). */
export interface OrganizationContentCounts {
  // #region Properties
  /** Spaces of the organization that are not in the trash. */
  readonly spaces: number;

  /** Tasks of the organization that are not in the trash, subtasks and archived tasks included. */
  readonly tasks: number;
  // #endregion
}
