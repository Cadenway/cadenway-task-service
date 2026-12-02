/** The verified person about to import, or to replay an import request. */
export interface CheckImportAccessInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The verified person. */
  readonly actorUserId: string;
  // #endregion
}
