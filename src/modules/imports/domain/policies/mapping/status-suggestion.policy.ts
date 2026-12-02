import { foldText } from '../parsing/import-text.policy.js';
import {
  DEFAULT_STATUS_NAMES,
  IMPORT_STATUS_KEYS,
} from '../../value-objects/import/import-status-key.value-object.js';
import type { ImportSpaceStatuses } from '../../value-objects/import/import-space-statuses.value-object.js';
import type { ImportStatusKey } from '../../value-objects/import/import-status-key.value-object.js';

/** The English names of the contract, folded, and the status each suggests ("Statuses"). */
const ENGLISH_NAMES: ReadonlyMap<string, ImportStatusKey> = new Map<string, ImportStatusKey>([
  ['triage', 'triage'],
  ['new', 'triage'],
  ['backlog', 'backlog'],
  ['to do', 'todo'],
  ['todo', 'todo'],
  ['open', 'todo'],
  ['selected for development', 'todo'],
  ['in progress', 'progress'],
  ['doing', 'progress'],
  ['ongoing', 'progress'],
  ['review', 'review'],
  ['in review', 'review'],
  ['code review', 'review'],
  ['testing', 'testing'],
  ['qa', 'testing'],
  ['in test', 'testing'],
  ['waiting', 'waiting'],
  ['on hold', 'waiting'],
  ['blocked', 'blocked'],
  ['done', 'done'],
  ['closed', 'done'],
  ['resolved', 'done'],
  ['complete', 'done'],
  ['cancelled', 'cancelled'],
  ['canceled', 'cancelled'],
  ["won't do", 'cancelled'],
]);

/** The Jira status categories that refine an unmatched status ("Status Category", "Jira"). */
const CATEGORIES: ReadonlyMap<string, ImportStatusKey> = new Map<string, ImportStatusKey>([
  ['to do', 'todo'],
  ['in progress', 'progress'],
  ['done', 'done'],
]);

/**
 * Suggests the status of a source value ("Statuses" of `openapi/public/imports.yaml`): the value
 * is compared, without regard to case, accents and surrounding spaces, with the names the space
 * shows (its own or the default French one), then the keys, then the English names of the
 * contract; a Jira status category refines a value none of them matches. A status the space no
 * longer uses is never suggested.
 *
 * @returns The suggested key, or `null` when nothing matches.
 */
export function suggestStatus(
  value: string,
  category: string | null,
  statuses: ImportSpaceStatuses,
): ImportStatusKey | null {
  const folded = foldText(value);
  const usable = (key: ImportStatusKey | undefined): key is ImportStatusKey =>
    key !== undefined && !statuses[key].hidden;
  const shown = IMPORT_STATUS_KEYS.find(
    (key) => foldText(statuses[key].name ?? DEFAULT_STATUS_NAMES[key]) === folded,
  );
  if (usable(shown)) return shown;
  const byKey = IMPORT_STATUS_KEYS.find((key) => key === folded);
  if (usable(byKey)) return byKey;
  const english = ENGLISH_NAMES.get(folded);
  if (usable(english)) return english;
  const refined = category === null ? undefined : CATEGORIES.get(foldText(category));
  return usable(refined) ? refined : null;
}
