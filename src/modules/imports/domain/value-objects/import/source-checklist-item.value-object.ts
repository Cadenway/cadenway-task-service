/** An item of the checklist of a source item, ticked when complete in the source. */
export interface SourceChecklistItem {
  // #region Properties
  /** The text as found. */
  readonly text: string;

  /** Whether the source marks it complete. */
  readonly done: boolean;
  // #endregion
}
