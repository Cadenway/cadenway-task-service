/**
 * Why a column or status/member mapping is refused (`details.issues` of
 * `422 import.mapping-invalid`): the member of the body, a stable code and an English message.
 */
export interface MappingIssue {
  // #region Properties
  /** JSON Pointer of the member of the body, `/statusMapping/2/value` for example. */
  readonly path: string;

  /** Stable machine code of the refusal. */
  readonly code:
    | 'unknown-index'
    | 'duplicate-index'
    | 'duplicate-field'
    | 'name-required'
    | 'field-not-allowed'
    | 'columns-not-applicable'
    | 'unknown-value'
    | 'duplicate-value';

  /** What is wrong, in English, without imported content. */
  readonly message: string;
  // #endregion
}
