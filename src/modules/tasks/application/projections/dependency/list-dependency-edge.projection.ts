/** A directed dependency between two tasks in the requested list. */
export interface ListDependencyEdge {
  // #region Properties
  /** Stable edge identity. */
  readonly id: string;

  /** Key of the task that blocks the other. */
  readonly blockerKey: string;

  /** Key of the task that is blocked. */
  readonly blockedKey: string;
  // #endregion
}
