import { describe, expect, it } from 'vitest';

import type { ImportReadingOptions } from '../../value-objects/import/import-reading-options.value-object.js';
import { JIRA_EXPORT, PRODUIT_BOARD } from './import-sources.fixture.js';
import { MAX_IMPORT_LISTS, MAX_IMPORT_TASKS, readSource } from './source-reading.policy.js';

const options: ImportReadingOptions = {
  source: 'csv',
  fileName: 'export-projets.csv',
  timeZone: 'Europe/Paris',
  dateOrder: 'day-first',
  columnFields: null,
};

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

describe('readSource: encoding, dispatch and the bounds of an import', () => {
  it('reads a UTF-8 file with a byte order mark', () => {
    const reading = readSource(
      new Uint8Array([0xef, 0xbb, 0xbf, ...utf8('Titre\nÉcran')]),
      options,
    );
    expect(reading).toMatchObject({ kind: 'read', document: { items: [{ name: 'Écran' }] } });
  });

  it('fails a file that is not UTF-8', () => {
    expect(
      readSource(new Uint8Array([0x54, 0x69, 0x74, 0x72, 0x65, 0x0a, 0xe9, 0x63]), options),
    ).toEqual({
      kind: 'failed',
      failure: 'file-unreadable',
    });
  });

  it('drops U+0000, which PostgreSQL cannot store, from CSV cells and Trello strings', () => {
    expect(readSource(utf8('name\n\u0000=A\u0000'), options)).toMatchObject({
      document: { items: [{ name: '=A' }] },
    });
    expect(
      readSource(utf8('{"lists":[],"cards":[{"name":"B\\u0000C"}]}'), {
        ...options,
        source: 'trello',
      }),
    ).toMatchObject({ document: { items: [{ name: 'BC' }] } });
  });

  it('dispatches a Trello board and a Jira export to their readers', () => {
    expect(
      readSource(utf8(JSON.stringify(PRODUIT_BOARD)), { ...options, source: 'trello' }).kind,
    ).toBe('read');
    expect(readSource(utf8(JIRA_EXPORT), { ...options, source: 'jira' }).kind).toBe('read');
  });

  it('fails above 5,000 tasks and subtasks, skipped rows not counted', () => {
    const rows = (count: number): string =>
      ['name', ...Array.from({ length: count }, (_, index) => `Tâche ${String(index)}`), ',,'].join(
        '\n',
      );
    expect(readSource(utf8(rows(MAX_IMPORT_TASKS)), options).kind).toBe('read');
    expect(readSource(utf8(rows(MAX_IMPORT_TASKS + 1)), options)).toEqual({
      kind: 'failed',
      failure: 'task-limit-exceeded',
    });
  });

  it('stops a compact file of nameless rows early, under 20 MiB, with the task limit', () => {
    const bytes = utf8(`name;x\n${';1\n'.repeat(6_000_000)}`);
    expect(bytes.byteLength).toBeLessThan(20_971_520);
    const started = performance.now();
    expect(readSource(bytes, options)).toEqual({ kind: 'failed', failure: 'task-limit-exceeded' });
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it('refuses a Trello board with more cards than the bound before reading them', () => {
    const cards = Array.from({ length: 20_001 }, () => ({}));
    expect(
      readSource(utf8(JSON.stringify({ lists: [], cards })), { ...options, source: 'trello' }),
    ).toEqual({ kind: 'failed', failure: 'task-limit-exceeded' });
  });

  it('fails above 20 lists', () => {
    const rows = (count: number): string =>
      [
        'name,list',
        ...Array.from({ length: count }, (_, index) => `T,Liste ${String(index)}`),
      ].join('\n');
    expect(readSource(utf8(rows(MAX_IMPORT_LISTS)), options).kind).toBe('read');
    expect(readSource(utf8(rows(MAX_IMPORT_LISTS + 1)), options)).toEqual({
      kind: 'failed',
      failure: 'list-limit-exceeded',
    });
  });
});
