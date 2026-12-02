/** The list an import created (`ImportCreatedList` of `openapi/public/imports.yaml`). */
export interface CreateImportedListOutput {
  // #region Properties
  /** Id of the new list. */
  readonly listId: string;

  /** Its name, as stored. */
  readonly name: string;
  // #endregion
}
