import { REPEATABLE_FIELDS } from '../../value-objects/import/import-field.value-object.js';
import type { ImportField } from '../../value-objects/import/import-field.value-object.js';
import type { ImportSource } from '../../value-objects/import/import-source.value-object.js';
import { foldText } from './import-text.policy.js';

/** The headers of a generic CSV file, folded, and the field each names ("Generic CSV"). */
const CSV_HEADERS: ReadonlyMap<string, ImportField> = new Map<string, ImportField>(
  (
    [
      ['name', ['name', 'title', 'task', 'summary', 'nom', 'titre', 'tache', 'intitule']],
      ['description', ['description', 'details', 'notes']],
      ['status', ['status', 'state', 'statut', 'etat']],
      ['priority', ['priority', 'priorite']],
      [
        'assignees',
        ['assignee', 'assignees', 'assigned to', 'owner', 'assigne', 'assignes', 'responsable'],
      ],
      ['labels', ['labels', 'label', 'tags', 'tag', 'etiquettes', 'etiquette']],
      ['dueDate', ['due', 'due date', 'deadline', 'echeance', "date d'echeance"]],
      ['startDate', ['start', 'start date', 'debut', 'date de debut']],
      ['estimate', ['estimate', 'estimation', 'temps estime']],
      ['list', ['list', 'liste', 'group', 'groupe']],
      ['sourceId', ['id', 'identifier', 'identifiant', 'key', 'cle']],
      ['parentSourceId', ['parent', 'parent id', 'tache parente']],
      ['reference', ['reference', 'ref']],
    ] as const
  ).flatMap(([field, headers]): [string, ImportField][] =>
    headers.map((header): [string, ImportField] => [header, field]),
  ),
);

/** The columns of a Jira CSV export, folded, and the field each names ("Jira"). */
const JIRA_HEADERS: ReadonlyMap<string, ImportField> = new Map<string, ImportField>([
  ['summary', 'name'],
  ['issue id', 'sourceId'],
  ['issue key', 'reference'],
  ['parent id', 'parentSourceId'],
  ['status', 'status'],
  ['status category', 'statusCategory'],
  ['resolution', 'resolution'],
  ['priority', 'priority'],
  ['assignee id', 'assignees'],
  ['labels', 'labels'],
  ['due date', 'dueDate'],
  ['start date', 'startDate'],
  ['custom field (start date)', 'startDate'],
  ['original estimate', 'estimate'],
  ['description', 'description'],
  ['comment', 'comment'],
  ['comments', 'comment'],
  ['project name', 'list'],
]);

/**
 * Recognizes the field of each header, without regard to case and accents: the Jira columns for
 * a `jira` file (`Parent` when no `Parent id`, `Assignee` as `assignees` when no `Assignee Id` and
 * as `assigneeName` beside one, `Project key` when no `Project name`), the generic table for a
 * `csv` file. Only `labels` and `comment` go to several columns; a later column naming another
 * field already taken is ignored.
 *
 * @returns The field of each header, `null` for an ignored column, in column order.
 */
export function recognizeFields(
  headers: readonly string[],
  source: Exclude<ImportSource, 'trello'>,
): readonly (ImportField | null)[] {
  const folded = headers.map(foldText);
  const present = new Set(folded);
  const taken = new Set<ImportField>();
  return folded.map((header): ImportField | null => {
    let field: ImportField | undefined;
    if (source === 'jira') {
      field = JIRA_HEADERS.get(header);
      if (header === 'parent' && !present.has('parent id')) field = 'parentSourceId';
      if (header === 'assignee') field = present.has('assignee id') ? 'assigneeName' : 'assignees';
      if (header === 'project key' && !present.has('project name')) field = 'list';
    } else {
      field = CSV_HEADERS.get(header);
    }
    if (field === undefined) return null;
    if (taken.has(field) && !REPEATABLE_FIELDS.includes(field)) return null;
    taken.add(field);
    return field;
  });
}

/** Whether a Jira column lists attachments, which are counted and never copied. */
export function isAttachmentHeader(header: string): boolean {
  const folded = foldText(header);
  return folded === 'attachment' || folded === 'attachments';
}
