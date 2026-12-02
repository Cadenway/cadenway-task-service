/** The cancellation of one of the person's imports. */
export interface CancelImportInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The verified person. */
  readonly actorUserId: string;

  /** The import. */
  readonly importId: string;

  /** The versions `If-Match` accepts, or `null` without the header. */
  readonly expectedVersions: readonly number[] | null;
  // #endregion
}
