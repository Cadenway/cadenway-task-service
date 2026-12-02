/** Where a page of imports ends, newest first by `(createdAt, id)`. */
export interface ImportPagePosition {
  // #region Properties
  /** Creation instant of the last import of the previous page. */
  readonly createdAt: Date;

  /** Its id, the tie-breaker. */
  readonly id: string;
  // #endregion
}
