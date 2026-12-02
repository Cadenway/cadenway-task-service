import type { ImportReadingOptions } from '../../value-objects/import/import-reading-options.value-object.js';
import type { SourceReading } from '../../value-objects/import/source-reading.value-object.js';
import { readTabular } from './tabular-reader.policy.js';
import { readTrello } from './trello-reader.policy.js';

/** Tasks and subtasks of one import at most (`task-limit-exceeded`, "Bounds"). */
export const MAX_IMPORT_TASKS: number = 5_000;

/** Lists of one import at most (`list-limit-exceeded`, "Bounds"). */
export const MAX_IMPORT_LISTS: number = 20;

/**
 * Reads an uploaded file into a document ("Flow" of `openapi/public/imports.yaml`): UTF-8 with an
 * optional byte order mark, then the Trello reader or the CSV reader of the source, then the
 * bounds of an import, 5,000 tasks and subtasks and 20 lists.
 *
 * @returns The document, or the failure the import takes.
 */
export function readSource(bytes: Uint8Array, options: ImportReadingOptions): SourceReading {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { kind: 'failed', failure: 'file-unreadable' };
  }
  // PostgreSQL text and jsonb cannot hold U+0000: the character is dropped from the whole file
  // before anything is read (the Trello reader drops its JSON escapes from each string).
  const clean = text.replaceAll('\u0000', '');
  const reading =
    options.source === 'trello' ? readTrello(clean, options) : readTabular(clean, options);
  if (reading.kind === 'failed') return reading;
  const { document } = reading;
  if (document.items.filter((item) => item.skip === null).length > MAX_IMPORT_TASKS) {
    return { kind: 'failed', failure: 'task-limit-exceeded' };
  }
  if (document.lists.length > MAX_IMPORT_LISTS) {
    return { kind: 'failed', failure: 'list-limit-exceeded' };
  }
  return reading;
}
