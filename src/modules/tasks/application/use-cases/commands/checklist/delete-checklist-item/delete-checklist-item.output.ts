/**
 * Interface DeleteChecklistItemOutput
 *
 * @description
 * What the route answers with, `204` and an `ETag`: the version of the task after the removal.
 */
export interface DeleteChecklistItemOutput {
  // #region Properties
  /** The version of the task. */
  readonly version: number;
  // #endregion
}
