import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';

import type { CsvRow } from '../../value-objects/import/csv-row.value-object.js';
import {
  detectDelimiter,
  MAX_CELL_LENGTH,
  MAX_RECORD_CELLS,
  MAX_SOURCE_RECORDS,
  readCsv,
} from './csv-reader.policy.js';

/** The records of a text that parses. */
function rowsOf(text: string, delimiter: string = ','): readonly CsvRow[] {
  const reading = readCsv(text, delimiter);
  if (reading.kind === 'failed') throw new Error(reading.failure);
  return reading.rows;
}

describe('detectDelimiter: the delimiter of the header record', () => {
  it('detects a semicolon export of a French spreadsheet', () => {
    expect(detectDelimiter('Titre;Statut;Assigné\nRefondre;En cours;CM')).toBe(';');
  });

  it('detects a tab-separated export', () => {
    expect(detectDelimiter('Name\tStatus\nSSO\tDone')).toBe('\t');
  });

  it('ignores delimiters inside a quoted header and keeps the comma on a tie', () => {
    expect(detectDelimiter('"Nom; complet",Statut\na,b')).toBe(',');
    expect(detectDelimiter('Name')).toBe(',');
  });
});

describe('readCsv: RFC 4180 records', () => {
  it('splits CRLF, LF and CR records and skips blank lines', () => {
    const rows = rowsOf('a,b\r\n1,2\n\n3,4\r5,6');
    expect(rows?.map((row) => [row.line, row.cells])).toEqual([
      [1, ['a', 'b']],
      [2, ['1', '2']],
      [4, ['3', '4']],
      [5, ['5', '6']],
    ]);
  });

  it('keeps delimiters, line breaks and doubled quotes inside a quoted cell', () => {
    const rows = rowsOf('Name;Notes\n"CAD-482; SSO";"Ligne 1\nLigne ""2"""\nNext;x', ';');
    expect(rows?.[1]?.cells).toEqual(['CAD-482; SSO', 'Ligne 1\nLigne "2"']);
    expect(rows?.[2]?.line).toBe(4);
  });

  it('marks a record with text after a closing quote or a stray quote as malformed', () => {
    const rows = rowsOf('a,b\n"x"y,2\nab"c,3\nok,4');
    expect(rows?.map((row) => row.malformed)).toEqual([false, true, true, false]);
  });

  it('marks a cell longer than 50,000 characters as malformed', () => {
    const rows = rowsOf(`a\n${'x'.repeat(MAX_CELL_LENGTH + 1)}\n${'y'.repeat(MAX_CELL_LENGTH)}`);
    expect(rows?.map((row) => row.malformed)).toEqual([false, true, false]);
  });

  it('refuses a file whose quote is never closed', () => {
    expect(readCsv('a,b\n"open,2\n3,4', ',')).toEqual({
      kind: 'failed',
      failure: 'file-unreadable',
    });
  });

  it('keeps an empty quoted cell as a record', () => {
    expect(rowsOf('a\n""\n')?.map((row) => row.cells)).toEqual([['a'], ['']]);
  });

  test.prop([
    fc.array(fc.array(fc.string({ maxLength: 12 }), { minLength: 1, maxLength: 5 }), {
      minLength: 1,
      maxLength: 8,
    }),
  ])('reads back every quoted record it is given', (records) => {
    const text = records
      .map((cells) => cells.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(','))
      .join('\r\n');
    expect(rowsOf(text)?.map((row) => row.cells)).toEqual(records);
  });

  it('keeps 50,000 code points of a cell and marks its row malformed', () => {
    const rows = rowsOf(`a\n"${'x'.repeat(MAX_CELL_LENGTH + 10)}"`);
    expect(rows[1]).toMatchObject({ malformed: true });
    expect(rows[1]?.cells[0]).toHaveLength(MAX_CELL_LENGTH);
  });

  it('keeps 101 cells of a record and marks a longer one malformed', () => {
    const rows = rowsOf(`a\n${Array.from({ length: 150 }, () => 'v').join(',')}`);
    expect(rows[1]?.cells).toHaveLength(MAX_RECORD_CELLS);
    expect(rows[1]?.malformed).toBe(true);
  });

  it('stops at the first record beyond the bound, skipped rows included, without reading on', () => {
    const records = (count: number): string => `name;x\n${';1\n'.repeat(count)}`;
    expect(readCsv(records(MAX_SOURCE_RECORDS), ';').kind).toBe('read');
    const huge = records(6_000_000);
    const started = performance.now();
    expect(readCsv(huge, ';')).toEqual({ kind: 'failed', failure: 'task-limit-exceeded' });
    expect(performance.now() - started).toBeLessThan(500);
  });
});
