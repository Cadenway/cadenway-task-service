/** The actor, task key and accepted source versions of a standalone copy. */
export interface DuplicateTaskInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;
  readonly actorUserId: string;
  readonly taskKey: string;
  readonly expectedVersions: readonly number[] | null;

  /** BCP 47 tag of the language of the copy suffix, English without it (`TaskDuplicate`). */
  readonly language?: string | undefined;
  // #endregion
}
