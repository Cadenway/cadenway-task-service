/** A list an import creates in its target space, in the import's write transaction. */
export interface CreateImportedListInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The person who started the import, the creator of the list. */
  readonly actorUserId: string;

  /** The target space. */
  readonly spaceId: string;

  /** The name of the list, trimmed, 1 to 80 characters. */
  readonly name: string;

  /** The import, carried by `list.created.v1`. */
  readonly importId: string;
  // #endregion
}
