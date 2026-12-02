import type { ImportStatusKey } from './import-status-key.value-object.js';

/**
 * How the target space shows each status: its own name (`null` for the default French name) and
 * whether it no longer uses it ("Statuts" of `openapi/public/spaces.yaml`).
 */
export type ImportSpaceStatuses = Readonly<
  Record<ImportStatusKey, { readonly name: string | null; readonly hidden: boolean }>
>;

/**
 * The statuses of a space that renames and hides none: what the analysis suggests from when the
 * target space can no longer be read, since `start` checks the space again anyway.
 */
export const UNCHANGED_SPACE_STATUSES: ImportSpaceStatuses = Object.freeze({
  triage: { name: null, hidden: false },
  backlog: { name: null, hidden: false },
  todo: { name: null, hidden: false },
  progress: { name: null, hidden: false },
  review: { name: null, hidden: false },
  testing: { name: null, hidden: false },
  waiting: { name: null, hidden: false },
  blocked: { name: null, hidden: false },
  done: { name: null, hidden: false },
  cancelled: { name: null, hidden: false },
});
