import type { CsvReading } from '../../value-objects/import/csv-reading.value-object.js';
import type { CsvRow } from '../../value-objects/import/csv-row.value-object.js';

/** Characters of a cell at most ("rows of up to 50,000 characters per cell", "Generic CSV"). */
export const MAX_CELL_LENGTH: number = 50_000;

/**
 * Cells of a record the reader keeps: one more than the 100 columns of an import, so a header
 * beyond the bound still fails with `column-limit-exceeded` and a longer row is malformed.
 */
export const MAX_RECORD_CELLS: number = 101;

/**
 * Records of a file at most, the header aside, skipped rows included: four times the 5,000 tasks
 * and subtasks of an import, so a file of nameless or malformed rows cannot make the reader hold
 * more than that before it fails with `task-limit-exceeded`.
 */
export const MAX_SOURCE_RECORDS: number = 20_000;

/** The delimiters a CSV file may use, in the order a tie is broken. */
const DELIMITERS: readonly string[] = [',', ';', '\t'];

/**
 * Detects the delimiter of a CSV file (`,`, `;` or tab, "Generic CSV" of
 * `openapi/public/imports.yaml`) from its first record: the one that occurs most often outside
 * quotes, a comma when none occurs or on a tie with it.
 */
export function detectDelimiter(text: string): string {
  const counts = new Map<string, number>(DELIMITERS.map((delimiter) => [delimiter, 0]));
  let quoted = false;
  for (const character of text) {
    if (character === '"') {
      quoted = !quoted;
    } else if (!quoted && (character === '\n' || character === '\r')) {
      break;
    } else if (!quoted && counts.has(character)) {
      counts.set(character, (counts.get(character) ?? 0) + 1);
    }
  }
  let best = ',';
  for (const delimiter of DELIMITERS) {
    if ((counts.get(delimiter) ?? 0) > (counts.get(best) ?? 0)) best = delimiter;
  }
  return best;
}

/** The state of the record being read. */
interface Pending {
  // #region Properties
  /** Cells completed so far, `MAX_RECORD_CELLS` at most. */
  cells: string[];

  /** Whether one of them does not parse. */
  malformed: boolean;

  /** Whether the record has one quoted cell, so it is not a blank line. */
  quoted: boolean;
  // #endregion
}

/**
 * Splits a CSV text into records as RFC 4180 says: cells separated by the delimiter, records by
 * CRLF, LF or CR, a quoted cell holding delimiters, line breaks and doubled quotes. Blank lines
 * are skipped. A record whose cell does not parse is kept and marked `malformed`, so the import
 * skips that row only (`row-malformed`).
 *
 * The bounds hold while reading, so a large file of small rows never becomes a large document: a
 * cell stops growing past 50,000 code points (the row is malformed), a record keeps
 * `MAX_RECORD_CELLS` cells (the row is malformed when it had more), and the reading stops at the
 * first record beyond `maxRecords` after the header.
 *
 * @returns The records, the header first; or `file-unreadable` when a quote is never closed, and
 * `task-limit-exceeded` beyond `maxRecords`.
 */
export function readCsv(
  text: string,
  delimiter: string,
  maxRecords: number = MAX_SOURCE_RECORDS,
): CsvReading {
  const rows: CsvRow[] = [];
  let pending: Pending = { cells: [], malformed: false, quoted: false };
  let cell = '';
  let cellPoints = 0;
  let inQuotes = false;
  let cellQuoted = false;
  let afterQuote = false;
  let line = 1;
  let recordLine = 1;

  const append = (character: string): void => {
    // A trailing surrogate completes the code point its leading surrogate started.
    const unit = character.charCodeAt(0);
    if (unit < 0xdc00 || unit > 0xdfff) cellPoints += 1;
    if (cellPoints > MAX_CELL_LENGTH) pending.malformed = true;
    else cell += character;
  };
  const endCell = (): void => {
    if (pending.cells.length < MAX_RECORD_CELLS) pending.cells.push(cell);
    else if (cell !== '' || cellQuoted) pending.malformed = true;
    pending.quoted ||= cellQuoted;
    cell = '';
    cellPoints = 0;
    cellQuoted = false;
    afterQuote = false;
  };
  const endRecord = (): boolean => {
    endCell();
    const blank = !pending.quoted && pending.cells.length === 1 && pending.cells[0] === '';
    if (!blank) {
      rows.push({ line: recordLine, cells: pending.cells, malformed: pending.malformed });
    }
    pending = { cells: [], malformed: false, quoted: false };
    return rows.length <= maxRecords + 1;
  };

  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (inQuotes) {
      if (character === '"') {
        if (text.charAt(index + 1) === '"') {
          append('"');
          index += 1;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else {
        if (character === '\n' || (character === '\r' && text.charAt(index + 1) !== '\n')) {
          line += 1;
        }
        append(character);
      }
    } else if (character === delimiter) {
      endCell();
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text.charAt(index + 1) === '\n') index += 1;
      if (!endRecord()) return { kind: 'failed', failure: 'task-limit-exceeded' };
      line += 1;
      recordLine = line;
    } else if (character === '"') {
      if (cellPoints === 0 && !cellQuoted) {
        inQuotes = true;
        cellQuoted = true;
      } else {
        pending.malformed = true;
        append(character);
      }
    } else {
      if (afterQuote) pending.malformed = true;
      append(character);
    }
  }
  if (inQuotes) return { kind: 'failed', failure: 'file-unreadable' };
  if ((cell !== '' || cellQuoted || pending.cells.length > 0) && !endRecord()) {
    return { kind: 'failed', failure: 'task-limit-exceeded' };
  }
  return { kind: 'read', rows };
}
