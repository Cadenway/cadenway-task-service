/**
 * A person as the source names them ("People" of `openapi/public/imports.yaml`): `value` is the
 * key sent back in `memberMapping` (the Trello `username`, the Jira account id or display name,
 * the CSV cell), each bounded to 255 characters, the e-mail address to 254.
 */
export interface SourcePerson {
  // #region Properties
  /** Key of the person in the source, trimmed, 1 to 255 characters. */
  readonly value: string;

  /** Name shown in the source, when the file gives one. */
  readonly displayName: string | null;

  /** E-mail address, only when the file itself holds one (a CSV cell). */
  readonly email: string | null;
  // #endregion
}
