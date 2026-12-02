import { fc, test } from '@fast-check/vitest';
import { describe, expect, it } from 'vitest';

import { detectDelimiter, MAX_CELL_LENGTH, readCsv } from './csv-reader.policy.js';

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
    const rows = readCsv('a,b\r\n1,2\n\n3,4\r5,6', ',');
    expect(rows?.map((row) => [row.line, row.cells])).toEqual([
      [1, ['a', 'b']],
      [2, ['1', '2']],
      [4, ['3', '4']],
      [5, ['5', '6']],
    ]);
  });

  it('keeps delimiters, line breaks and doubled quotes inside a quoted cell', () => {
    const rows = readCsv('Name;Notes\n"CAD-482; SSO";"Ligne 1\nLigne ""2"""\nNext;x', ';');
    expect(rows?.[1]?.cells).toEqual(['CAD-482; SSO', 'Ligne 1\nLigne "2"']);
    expect(rows?.[2]?.line).toBe(4);
  });

  it('marks a record with text after a closing quote or a stray quote as malformed', () => {
    const rows = readCsv('a,b\n"x"y,2\nab"c,3\nok,4', ',');
    expect(rows?.map((row) => row.malformed)).toEqual([false, true, true, false]);
  });

  it('marks a cell longer than 50,000 characters as malformed', () => {
    const rows = readCsv(
      `a\n${'x'.repeat(MAX_CELL_LENGTH + 1)}\n${'y'.repeat(MAX_CELL_LENGTH)}`,
      ',',
    );
    expect(rows?.map((row) => row.malformed)).toEqual([false, true, false]);
  });

  it('refuses a file whose quote is never closed', () => {
    expect(readCsv('a,b\n"open,2\n3,4', ',')).toBeNull();
  });

  it('keeps an empty quoted cell as a record', () => {
    expect(readCsv('a\n""\n', ',')?.map((row) => row.cells)).toEqual([['a'], ['']]);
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
    expect(readCsv(text, ',')?.map((row) => row.cells)).toEqual(records);
  });
});
