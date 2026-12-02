/** Why an import failed (`ImportFailureCode` of `openapi/public/imports.yaml`). */
export type ImportFailureCode =
  | 'file-missing'
  | 'file-unreadable'
  | 'format-unrecognized'
  | 'task-limit-exceeded'
  | 'list-limit-exceeded'
  | 'column-limit-exceeded'
  | 'space-unavailable'
  | 'membership-unavailable'
  | 'timed-out'
  | 'internal-error';
