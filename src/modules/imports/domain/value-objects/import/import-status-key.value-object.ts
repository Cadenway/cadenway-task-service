/**
 * Key of a task status, in the order of the workflow (`StatusKey` of
 * `openapi/public/imports.yaml`); a space renames or hides a status, it never adds one.
 */
export type ImportStatusKey =
  | 'triage'
  | 'backlog'
  | 'todo'
  | 'progress'
  | 'review'
  | 'testing'
  | 'waiting'
  | 'blocked'
  | 'done'
  | 'cancelled';

/** The ten keys in the order of the workflow. */
export const IMPORT_STATUS_KEYS: readonly ImportStatusKey[] = Object.freeze([
  'triage',
  'backlog',
  'todo',
  'progress',
  'review',
  'testing',
  'waiting',
  'blocked',
  'done',
  'cancelled',
]);

/**
 * The default French name of each status, as a space shows it when it does not rename it
 * (`StatusKey` of `openapi/public/imports.yaml`).
 */
export const DEFAULT_STATUS_NAMES: Readonly<Record<ImportStatusKey, string>> = Object.freeze({
  triage: 'À trier',
  backlog: 'À planifier',
  todo: 'À faire',
  progress: 'En cours',
  review: 'En revue',
  testing: 'En validation',
  waiting: 'En attente',
  blocked: 'Bloqué',
  done: 'Terminé',
  cancelled: 'Annulé',
});
