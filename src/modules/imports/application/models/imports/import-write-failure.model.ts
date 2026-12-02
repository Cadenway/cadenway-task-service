/**
 * A failure of the write transaction of a run that rolls everything back and fails the import
 * with its code (`ImportFailureCode`): the space or the importer's `edit` is gone
 * (`space-unavailable`), or the membership state cannot be read (`membership-unavailable`).
 */
export class ImportWriteFailure extends Error {
  // #region Constructor
  /** Names the failure code of the import. */
  public constructor(public readonly code: 'space-unavailable' | 'membership-unavailable') {
    super(`The write of the import failed (${code}).`);
    this.name = 'ImportWriteFailure';
  }
  // #endregion
}
