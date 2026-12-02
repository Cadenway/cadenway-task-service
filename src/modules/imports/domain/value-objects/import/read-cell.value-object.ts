/**
 * A cell read as a typed value: `value` is `null` for an empty cell or one that could not be read,
 * and `unreadable` tells the two apart (`date-unreadable`, `estimate-unreadable` of
 * `ImportIssueCode`).
 */
export interface ReadCell<TValue> {
  // #region Properties
  /** The value, or `null`. */
  readonly value: TValue | null;

  /** Whether a non-empty cell could not be read. */
  readonly unreadable: boolean;
  // #endregion
}
