/** One record of a CSV file, as RFC 4180 splits it. */
export interface CsvRow {
  // #region Properties
  /** One-based line of the file where the record starts. */
  readonly line: number;

  /** The cells, quotes removed and doubled quotes undone. */
  readonly cells: readonly string[];

  /**
   * Whether a cell does not parse: text after a closing quote, a quote inside an unquoted cell, or
   * a cell longer than 50,000 characters (`row-malformed`).
   */
  readonly malformed: boolean;
  // #endregion
}
