import { describe, expect, it } from 'vitest';

import { encodeSourceRefCell, renderReport } from './import-report.policy.js';

/** `x-cadenway-cell-encoding-examples` of `GET /v1/imports/{importId}/report`. */
const CONTRACT_EXAMPLES: readonly (readonly [string, string])[] = [
  ['=HYPERLINK("https://example.com","clic")', '"\'=HYPERLINK(""https://example.com"",""clic"")"'],
  ['+33 6 12 34 56 78', '"\'+33 6 12 34 56 78"'],
  ['-2+3', '"\'-2+3"'],
  ['@SUM(A1:A9)', '"\'@SUM(A1:A9)"'],
  ['\t=1+1', '"\'=1+1"'],
  ['\r=1+1', '"\'=1+1"'],
  ["\u0000=cmd|' /C calc'!A0", "\"'=cmd|' /C calc'!A0\""],
  ['CAD-12;x\ny', '"CAD-12;xy"'],
  ['Abc12345', '"Abc12345"'],
];

describe('encodeSourceRefCell: spreadsheet-safe sourceRef cells', () => {
  it.each(CONTRACT_EXAMPLES)('encodes %j as the contract writes it', (input, output) => {
    expect(encodeSourceRefCell(input)).toBe(output);
  });

  it('removes C1 controls and DEL before looking for a formula', () => {
    expect(encodeSourceRefCell('\u0085\u007f=1')).toBe('"\'=1"');
  });

  it('cuts the cell to 255 characters before encoding it', () => {
    expect(encodeSourceRefCell('"'.repeat(300))).toBe(`"${'""'.repeat(255)}"`);
  });

  it('keeps a text without a formula start untouched but quoted', () => {
    expect(encodeSourceRefCell('Tâche 12 = fini')).toBe('"Tâche 12 = fini"');
  });
});

describe('renderReport: the CSV file of a completed import', () => {
  it('writes the byte order mark, the header and one bare row per entry', () => {
    expect(
      renderReport([
        { sourceRef: 'Abc12345', line: null, outcome: 'created', code: null, taskKey: 'PRO-4' },
        {
          sourceRef: 'KdP0qL2x',
          line: null,
          outcome: 'adjusted',
          code: 'member-unmatched',
          taskKey: 'PRO-5',
        },
        { sourceRef: 'Zx81mN0a', line: null, outcome: 'skipped', code: 'archived', taskKey: null },
      ]),
    ).toBe(
      '\uFEFFsourceRef;line;outcome;code;taskKey\n"Abc12345";;created;;PRO-4\n"KdP0qL2x";;adjusted;member-unmatched;PRO-5\n"Zx81mN0a";;skipped;archived;\n',
    );
  });

  it('matches the adversarial example of the contract', () => {
    expect(
      renderReport([
        {
          sourceRef: '=HYPERLINK("https://example.com","clic")',
          line: 2,
          outcome: 'created',
          code: null,
          taskKey: 'PRO-6',
        },
        {
          sourceRef: '\t=1+1',
          line: 7,
          outcome: 'skipped',
          code: 'duplicate-source-id',
          taskKey: null,
        },
        {
          sourceRef: 'CAD-12;x\ny',
          line: 9,
          outcome: 'skipped',
          code: 'name-missing',
          taskKey: null,
        },
      ]),
    ).toBe(
      '\uFEFFsourceRef;line;outcome;code;taskKey\n"\'=HYPERLINK(""https://example.com"",""clic"")";2;created;;PRO-6\n"\'=1+1";7;skipped;duplicate-source-id;\n"CAD-12;xy";9;skipped;name-missing;\n',
    );
  });
});
