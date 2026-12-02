import type { ImportField } from '../../value-objects/import/import-field.value-object.js';
import type { ImportReadingOptions } from '../../value-objects/import/import-reading-options.value-object.js';
import type { ImportSkipCode } from '../../value-objects/import/import-skip-code.value-object.js';
import type { SourceColumn } from '../../value-objects/import/source-column.value-object.js';
import type { SourceComment } from '../../value-objects/import/source-comment.value-object.js';
import type { SourceItem } from '../../value-objects/import/source-item.value-object.js';
import type { SourceList } from '../../value-objects/import/source-list.value-object.js';
import type { SourcePerson } from '../../value-objects/import/source-person.value-object.js';
import type { SourceReading } from '../../value-objects/import/source-reading.value-object.js';
import { detectDelimiter, readCsv } from './csv-reader.policy.js';
import { MAX_IMPORT_COMMENTS, takeComments } from './import-bounds.policy.js';
import { isAttachmentHeader, recognizeFields } from './header-recognition.policy.js';
import { readDateCell, readEstimateCell, splitValues } from './import-cell.policy.js';
import { boundedCell, looksLikeEmail } from './import-text.policy.js';

/** Columns of a file at most (`column-limit-exceeded`). */
export const MAX_COLUMNS: number = 100;

/** Characters of a list name (`ListName`). */
export const MAX_LIST_NAME_LENGTH: number = 80;

/** Characters of a value the analysis reports: a status, a person, a reference. */
export const MAX_VALUE_LENGTH: number = 255;

/**
 * The name of the list of a CSV file without a `list` column: the file name without its
 * extension ("Generic CSV"), bounded to 80 characters; `Import` for a name left empty.
 */
export function fileListName(fileName: string): string {
  const base = fileName.trim().replace(/\.[^.]*$/u, '');
  return boundedCell(base, MAX_LIST_NAME_LENGTH) ?? 'Import';
}

/** The cells of one row by field, the first column of a field winning except for repeatable ones. */
class RowCells {
  // #region Constructor
  /** Binds a row to the fields of its columns. */
  public constructor(
    private readonly cells: readonly string[],
    private readonly fields: readonly (ImportField | null)[],
  ) {}
  // #endregion

  // #region Methods
  /** The cell of the first column read as the field, or `null`. */
  public one(field: ImportField): string | null {
    const index = this.fields.indexOf(field);
    return index < 0 ? null : (this.cells[index] ?? null);
  }

  /** The cells of every column read as the field, in column order. */
  public all(field: ImportField): readonly string[] {
    return this.fields.flatMap((candidate, index) =>
      candidate === field ? [this.cells[index] ?? ''] : [],
    );
  }
  // #endregion
}

/**
 * Reads a Jira comment cell, `<date>;<author account id>;<text>` ("Jira"), its date in the import's
 * time zone; a cell without that shape is all text, without author or date.
 */
function readJiraComment(cell: string, options: ImportReadingOptions): SourceComment | null {
  if (cell.trim() === '') return null;
  const first = cell.indexOf(';');
  const second = first < 0 ? -1 : cell.indexOf(';', first + 1);
  if (second < 0) return { author: null, date: null, text: cell.trim() };
  const date = readDateCell(cell.slice(0, first), options.dateOrder, options.timeZone).value;
  const author = boundedCell(cell.slice(first + 1, second), MAX_VALUE_LENGTH);
  return {
    author: author === null ? null : { value: author, displayName: null, email: null },
    date,
    text: cell.slice(second + 1).trim(),
  };
}

/** The people of a row: one Jira assignee with its display name, or the split CSV cell. */
function readAssignees(cells: RowCells, options: ImportReadingOptions): readonly SourcePerson[] {
  const cell = cells.one('assignees');
  if (options.source === 'jira') {
    const value = boundedCell(cell, MAX_VALUE_LENGTH);
    if (value === null) return [];
    return [
      {
        value,
        displayName: boundedCell(cells.one('assigneeName'), MAX_VALUE_LENGTH),
        email: null,
      },
    ];
  }
  const people: SourcePerson[] = [];
  for (const part of splitValues(cell)) {
    const value = boundedCell(part, MAX_VALUE_LENGTH);
    if (value === null || people.some((person) => person.value === value)) continue;
    people.push({ value, displayName: null, email: looksLikeEmail(value) ? value : null });
  }
  return people;
}

/**
 * Reads a `jira` or `csv` file ("Jira" and "Generic CSV" of `openapi/public/imports.yaml`): the
 * delimiter is detected, the records split as RFC 4180 says, the header recognized (or the fields
 * of a column re-analysis applied), then each row becomes an item. A row whose cells do not parse,
 * or with more non-empty cells than headers, is skipped (`row-malformed`), a row without a name
 * (`name-missing`), and a second row with the same `sourceId` (`duplicate-source-id`). Each item
 * goes to the list of its `list` cell, or to the list named after the file.
 *
 * @returns The document, or the failure: `file-unreadable` for an unclosed quote,
 * `format-unrecognized` without a header row (or, at the first analysis of a `jira` file, without
 * a `Summary` column), `column-limit-exceeded` above 100 columns.
 */
export function readTabular(text: string, options: ImportReadingOptions): SourceReading {
  const source = options.source === 'jira' ? 'jira' : 'csv';
  const reading = readCsv(text, detectDelimiter(text));
  if (reading.kind === 'failed') return reading;
  const [header, ...data] = reading.rows;
  if (header === undefined || header.cells.every((cell) => cell.trim() === '')) {
    return { kind: 'failed', failure: 'format-unrecognized' };
  }
  if (header.cells.length > MAX_COLUMNS) {
    return { kind: 'failed', failure: 'column-limit-exceeded' };
  }
  const headers = header.cells.map((cell) => cell.trim());
  const recognized = recognizeFields(headers, source);
  if (
    source === 'jira' &&
    options.columnFields === null &&
    !recognized.some((field, index) => field === 'name' && /^summary$/iu.test(headers[index] ?? ''))
  ) {
    return { kind: 'failed', failure: 'format-unrecognized' };
  }
  const fields: readonly (ImportField | null)[] =
    options.columnFields === null
      ? recognized
      : headers.map(
          (_header, index) =>
            options.columnFields?.find((column) => column.index === index)?.field ?? null,
        );
  const attachmentColumns = headers.flatMap((cell, index) =>
    source === 'jira' && isAttachmentHeader(cell) ? [index] : [],
  );

  const columns: SourceColumn[] = headers.map((cell, index) => {
    const samples: string[] = [];
    for (const row of data) {
      if (samples.length === 3) break;
      const sample = boundedCell(row.cells[index], 100);
      if (sample !== null) samples.push(sample);
    }
    return {
      index,
      header: boundedCell(cell, MAX_VALUE_LENGTH) ?? '',
      field: fields[index] ?? null,
      samples,
    };
  });

  const defaultList = fileListName(options.fileName);
  const seenIds = new Set<string>();
  const commentBudget = { remaining: MAX_IMPORT_COMMENTS };
  const items: SourceItem[] = data.map((row): SourceItem => {
    const cells = new RowCells(row.cells, fields);
    const sourceId = boundedCell(cells.one('sourceId'), MAX_VALUE_LENGTH);
    const reference = boundedCell(cells.one('reference'), MAX_VALUE_LENGTH);
    const name = cells.one('name') ?? '';
    const extra = row.cells.slice(headers.length).some((cell) => cell.trim() !== '');
    let skip: ImportSkipCode | null = null;
    if (row.malformed || extra) skip = 'row-malformed';
    else if (name.trim() === '') skip = 'name-missing';
    else if (sourceId !== null && seenIds.has(sourceId)) skip = 'duplicate-source-id';
    if (skip === null && sourceId !== null) seenIds.add(sourceId);
    const description = cells.one('description');
    // Only a row the import keeps reads its comments and spends the budget of the import: a
    // skipped row neither consumes it nor costs the parsing of its comment cells.
    const comments =
      skip === null
        ? takeComments(
            cells
              .all('comment')
              .map((cell) => readJiraComment(cell, options))
              .filter((comment): comment is SourceComment => comment !== null),
            commentBudget,
          )
        : { kept: [], omitted: 0 };
    return {
      sourceRef: reference ?? sourceId ?? '',
      line: row.line,
      listRef: boundedCell(cells.one('list'), MAX_VALUE_LENGTH) ?? defaultList,
      sourceId,
      parentSourceId: boundedCell(cells.one('parentSourceId'), MAX_VALUE_LENGTH),
      name,
      description: description === null || description.trim() === '' ? null : description,
      status: boundedCell(cells.one('status'), MAX_VALUE_LENGTH),
      statusCategory: boundedCell(cells.one('statusCategory'), MAX_VALUE_LENGTH),
      resolution: boundedCell(cells.one('resolution'), MAX_VALUE_LENGTH),
      priority: boundedCell(cells.one('priority'), MAX_VALUE_LENGTH),
      assignees: readAssignees(cells, options),
      labels: cells.all('labels').flatMap(splitValues),
      dueDate: readDateCell(cells.one('dueDate'), options.dateOrder, options.timeZone),
      startDate: readDateCell(cells.one('startDate'), options.dateOrder, options.timeZone),
      estimateMinutes: readEstimateCell(cells.one('estimate'), source),
      checklist: [],
      comments: comments.kept,
      omittedComments: comments.omitted,
      attachmentCount: attachmentColumns.filter((index) => (row.cells[index] ?? '').trim() !== '')
        .length,
      skip,
    };
  });

  const lists: SourceList[] = [];
  for (const item of items) {
    if (item.skip !== null || lists.some((list) => list.sourceRef === item.listRef)) continue;
    lists.push({
      sourceRef: item.listRef,
      name: boundedCell(item.listRef, MAX_LIST_NAME_LENGTH) ?? defaultList,
    });
  }
  if (lists.length === 0) lists.push({ sourceRef: defaultList, name: defaultList });
  return { kind: 'read', document: { lists, items, columns } };
}
