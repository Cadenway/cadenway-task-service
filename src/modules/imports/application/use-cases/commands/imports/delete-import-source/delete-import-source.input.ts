/** The file of an ended import to delete from Storage. */
export interface DeleteImportSourceInput {
  // #region Properties
  /** The organization of the job. */
  readonly organizationId: string;

  /** The reservation that names the file. */
  readonly uploadId: string;
  // #endregion
}
