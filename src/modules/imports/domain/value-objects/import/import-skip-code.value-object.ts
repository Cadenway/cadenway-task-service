/**
 * Why no task is created for a source item (the `skipped` codes of `ImportIssueCode`,
 * `openapi/public/imports.yaml`).
 */
export type ImportSkipCode = 'archived' | 'name-missing' | 'row-malformed' | 'duplicate-source-id';
