/**
 * What a column of a `jira` or `csv` file is read as (`ImportField` of
 * `openapi/public/imports.yaml`).
 */
export type ImportField =
  | 'name'
  | 'description'
  | 'status'
  | 'priority'
  | 'assignees'
  | 'labels'
  | 'dueDate'
  | 'startDate'
  | 'estimate'
  | 'list'
  | 'sourceId'
  | 'parentSourceId'
  | 'reference'
  | 'statusCategory'
  | 'resolution'
  | 'assigneeName'
  | 'comment';

/** Every field, in the order of the contract. */
export const IMPORT_FIELDS: readonly ImportField[] = Object.freeze([
  'name',
  'description',
  'status',
  'priority',
  'assignees',
  'labels',
  'dueDate',
  'startDate',
  'estimate',
  'list',
  'sourceId',
  'parentSourceId',
  'reference',
  'statusCategory',
  'resolution',
  'assigneeName',
  'comment',
]);

/** The fields a `csv` import refuses (`422 import.mapping-invalid`). */
export const JIRA_ONLY_FIELDS: readonly ImportField[] = Object.freeze([
  'statusCategory',
  'resolution',
  'assigneeName',
  'comment',
]);

/** The fields several columns may carry, their values combined in column order. */
export const REPEATABLE_FIELDS: readonly ImportField[] = Object.freeze(['labels', 'comment']);
