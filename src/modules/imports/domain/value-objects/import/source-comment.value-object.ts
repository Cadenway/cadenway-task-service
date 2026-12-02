import type { SourcePerson } from './source-person.value-object.js';

/**
 * A comment of a source item ("Comments" of `openapi/public/imports.yaml`): its author, its
 * calendar date in the import's time zone and its text, before the header line is added.
 */
export interface SourceComment {
  // #region Properties
  /** The author, or `null` when the source does not name one. */
  readonly author: SourcePerson | null;

  /** The date `YYYY-MM-DD`, or `null` when the source date cannot be read. */
  readonly date: string | null;

  /** The text as found. */
  readonly text: string;
  // #endregion
}
