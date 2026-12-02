import type { CsvRow } from '../../value-objects/import/csv-row.value-object.js';
import { codePointLength } from './import-text.policy.js';

/** Characters of a cell at most ("rows of up to 50,000 characters per cell", "Generic CSV"). */
export const MAX_CELL_LENGTH: number = 50_000;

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
  /** Cells completed so far. */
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
 * @returns The records, the header first, or `null` when a quote is never closed: the file does
 * not parse (`file-unreadable`).
 */
export function readCsv(text: string, delimiter: string): readonly CsvRow[] | null {
  const rows: CsvRow[] = [];
  let pending: Pending = { cells: [], malformed: false, quoted: false };
  let cell = '';
  let inQuotes = false;
  let cellQuoted = false;
  let afterQuote = false;
  let line = 1;
  let recordLine = 1;

  const endCell = (): void => {
    if (cell.length > MAX_CELL_LENGTH && codePointLength(cell) > MAX_CELL_LENGTH) {
      pending.malformed = true;
    }
    pending.cells.push(cell);
    pending.quoted ||= cellQuoted;
    cell = '';
    cellQuoted = false;
    afterQuote = false;
  };
  const endRecord = (): void => {
    endCell();
    const blank = !pending.quoted && pending.cells.length === 1 && pending.cells[0] === '';
    if (!blank) {
      rows.push({ line: recordLine, cells: pending.cells, malformed: pending.malformed });
    }
    pending = { cells: [], malformed: false, quoted: false };
  };

  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (inQuotes) {
      if (character === '"') {
        if (text.charAt(index + 1) === '"') {
          cell += '"';
          index += 1;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else {
        if (character === '\n' || (character === '\r' && text.charAt(index + 1) !== '\n')) {
          line += 1;
        }
        cell += character;
      }
    } else if (character === delimiter) {
      endCell();
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && text.charAt(index + 1) === '\n') index += 1;
      endRecord();
      line += 1;
      recordLine = line;
    } else if (character === '"') {
      if (cell === '' && !cellQuoted) {
        inQuotes = true;
        cellQuoted = true;
      } else {
        pending.malformed = true;
        cell += character;
      }
    } else {
      if (afterQuote) pending.malformed = true;
      cell += character;
    }
  }
  if (inQuotes) return null;
  if (cell !== '' || cellQuoted || pending.cells.length > 0) endRecord();
  return rows;
}
