/** Base of the errors of the import domain: an invalid state or a refused transition. */
export abstract class DomainError extends Error {
  // #region Constructor
  /** Sets the type name and describes the rule without exposing any imported content. */
  protected constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
  // #endregion
}
