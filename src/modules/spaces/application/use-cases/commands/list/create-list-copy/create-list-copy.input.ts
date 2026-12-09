/** The authenticated actor and source list to copy. */
export interface CreateListCopyInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;
  readonly actorUserId: string;
  readonly sourceListId: string;

  /** BCP 47 tag of the language of the copy suffix, English without it (`ListDuplicate`). */
  readonly language?: string | undefined;
  // #endregion
}
