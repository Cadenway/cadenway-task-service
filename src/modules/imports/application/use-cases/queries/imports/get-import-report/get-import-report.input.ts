/** The report of one of the person's imports. */
export interface GetImportReportInput {
  // #region Properties
  /** The verified tenant. */
  readonly organizationId: string;

  /** The verified person. */
  readonly actorUserId: string;

  /** The import. */
  readonly importId: string;
  // #endregion
}
