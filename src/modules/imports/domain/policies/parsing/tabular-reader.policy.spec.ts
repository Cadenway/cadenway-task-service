import { describe, expect, it } from 'vitest';

import type { ImportReadingOptions } from '../../value-objects/import/import-reading-options.value-object.js';
import type { SourceDocument } from '../../value-objects/import/source-document.value-object.js';
import { recognizeFields } from './header-recognition.policy.js';
import { JIRA_EXPORT } from './import-sources.fixture.js';
import { fileListName, readTabular } from './tabular-reader.policy.js';

const jiraOptions: ImportReadingOptions = {
  source: 'jira',
  fileName: 'Jira.csv',
  timeZone: 'Europe/Paris',
  dateOrder: 'day-first',
  columnFields: null,
};

const csvOptions: ImportReadingOptions = {
  ...jiraOptions,
  source: 'csv',
  fileName: 'export-projets.csv',
};

function read(text: string, options: ImportReadingOptions): SourceDocument {
  const reading = readTabular(text, options);
  if (reading.kind !== 'read') throw new Error(`Expected a document, got ${reading.failure}`);
  return reading.document;
}

describe('recognizeFields: English and French headers', () => {
  it('recognizes the generic headers without regard to case and accents', () => {
    expect(
      recognizeFields(
        [
          'Titre',
          'STATUT',
          'Assignés',
          'Étiquettes',
          'Date d’échéance',
          'Temps estimé',
          'Clé',
          'Tâche parente',
          'Client',
        ],
        'csv',
      ),
    ).toEqual([
      'name',
      'status',
      'assignees',
      'labels',
      'dueDate',
      'estimate',
      'sourceId',
      'parentSourceId',
      null,
    ]);
  });

  it('gives a field to one column only, except labels and comment', () => {
    expect(recognizeFields(['Name', 'Title', 'Tags', 'Labels'], 'csv')).toEqual([
      'name',
      null,
      'labels',
      'labels',
    ]);
  });

  it('reads Jira Assignee as the display name beside Assignee Id, and as the key without it', () => {
    expect(recognizeFields(['Assignee', 'Assignee Id'], 'jira')).toEqual([
      'assigneeName',
      'assignees',
    ]);
    expect(recognizeFields(['Assignee'], 'jira')).toEqual(['assignees']);
    expect(recognizeFields(['Parent', 'Project key'], 'jira')).toEqual(['parentSourceId', 'list']);
    expect(recognizeFields(['Parent', 'Parent id', 'Project key', 'Project name'], 'jira')).toEqual(
      [null, 'parentSourceId', null, 'list'],
    );
  });
});

describe('readTabular: a Jira export', () => {
  const document = read(JIRA_EXPORT, jiraOptions);

  it('creates one list per project in order of first appearance', () => {
    expect(document.lists).toEqual([
      { sourceRef: 'Atelier Nord', name: 'Atelier Nord' },
      { sourceRef: 'Marketing', name: 'Marketing' },
    ]);
  });

  it('reads every field of an issue', () => {
    const [sso] = document.items;
    expect(sso).toMatchObject({
      sourceRef: 'CAD-482',
      line: 2,
      sourceId: '10482',
      parentSourceId: null,
      name: 'Refondre l’écran de connexion SSO',
      description: 'Le flux SSO **actuel**, à revoir.',
      status: 'In Progress',
      statusCategory: 'In Progress',
      priority: 'High',
      assignees: [{ value: '712020:cm', displayName: 'Camille Martin', email: null }],
      labels: ['Auth', 'Front'],
      dueDate: { value: '2026-11-12', unreadable: false },
      estimateMinutes: { value: 480, unreadable: false },
      attachmentCount: 1,
      skip: null,
    });
    expect(sso?.comments).toEqual([
      {
        author: { value: '712020:ir', displayName: null, email: null },
        date: '2026-11-10',
        text: 'Maquette validée',
      },
      {
        author: { value: '712020:cm', displayName: null, email: null },
        date: '2026-11-11',
        text: 'Merci, je reprends',
      },
    ]);
  });

  it('links a sub-task to its parent and skips a row without a summary', () => {
    expect(document.items[1]?.parentSourceId).toBe('10482');
    expect(document.items[3]).toMatchObject({ sourceRef: 'CAD-491', skip: 'name-missing' });
  });

  it('shows every column with its field and three samples', () => {
    expect(document.columns[0]).toEqual({
      index: 0,
      header: 'Summary',
      field: 'name',
      samples: [
        'Refondre l’écran de connexion SSO',
        'Ajouter le bouton Google',
        'Doublon du ticket SSO',
      ],
    });
    expect(document.columns.find((column) => column.header === 'Sprint')?.field).toBeNull();
  });

  it('refuses a Jira file without a Summary column at its first analysis', () => {
    expect(readTabular('Key,Status\nCAD-1,Done', jiraOptions)).toEqual({
      kind: 'failed',
      failure: 'format-unrecognized',
    });
  });
});

describe('readTabular: a generic CSV file', () => {
  it('reads a French semicolon export into the list named after the file', () => {
    const document = read(
      'Titre;Statut;Échéance;Assigné;Client\nRefondre l’écran;En cours;12/11/2026;camille.martin@ateliernord.fr, Hugo;Studio Pixel\n',
      csvOptions,
    );
    expect(document.lists).toEqual([{ sourceRef: 'export-projets', name: 'export-projets' }]);
    expect(document.items[0]).toMatchObject({
      sourceRef: '',
      line: 2,
      listRef: 'export-projets',
      status: 'En cours',
      dueDate: { value: '2026-11-12', unreadable: false },
      assignees: [
        {
          value: 'camille.martin@ateliernord.fr',
          displayName: null,
          email: 'camille.martin@ateliernord.fr',
        },
        { value: 'Hugo', displayName: null, email: null },
      ],
    });
  });

  it('skips malformed, nameless and duplicate rows and keeps the others', () => {
    const document = read(
      'id,name,parent\nA1,"Ouvrir"x,\nA2,,\nA3,Premier,\nA3,Deuxième,\nA4,Troisième,A3,extra\n',
      csvOptions,
    );
    expect(document.items.map((item) => [item.sourceRef, item.skip])).toEqual([
      ['A1', 'row-malformed'],
      ['A2', 'name-missing'],
      ['A3', null],
      ['A3', 'duplicate-source-id'],
      ['A4', 'row-malformed'],
    ]);
  });

  it('applies the fields of a column re-analysis instead of the headers', () => {
    const document = read('Client,Sujet\nStudio Pixel,Refonte\n', {
      ...csvOptions,
      columnFields: [
        { index: 1, field: 'name' },
        { index: 0, field: 'list' },
      ],
    });
    expect(document.columns.map((column) => column.field)).toEqual(['list', 'name']);
    expect(document.items[0]).toMatchObject({ name: 'Refonte', listRef: 'Studio Pixel' });
    expect(document.lists).toEqual([{ sourceRef: 'Studio Pixel', name: 'Studio Pixel' }]);
  });

  it('fails a file without a header row, with an unclosed quote or with more than 100 columns', () => {
    expect(readTabular('\n\n', csvOptions)).toEqual({
      kind: 'failed',
      failure: 'format-unrecognized',
    });
    expect(readTabular('name\n"open', csvOptions)).toEqual({
      kind: 'failed',
      failure: 'file-unreadable',
    });
    expect(
      readTabular(
        Array.from({ length: 101 }, (_, index) => `c${String(index)}`).join(','),
        csvOptions,
      ),
    ).toEqual({
      kind: 'failed',
      failure: 'column-limit-exceeded',
    });
  });

  it('names the list after the file without its extension', () => {
    expect(fileListName('  Plan 2026.final.csv ')).toBe('Plan 2026.final');
    expect(fileListName('.csv')).toBe('Import');
  });
});

describe('readTabular: the comment budget of a Jira export', () => {
  it('spends it on kept rows only, whatever skipped rows come first', () => {
    const skipped = [
      ...Array.from(
        { length: 5_001 },
        () => ',"10/Nov/26 9:15 AM;712020:ir;a","10/Nov/26 9:16 AM;712020:ir;b"',
      ),
      ...Array.from({ length: 5_001 }, () => 'Doublon,"10/Nov/26 9:15 AM;712020:ir;a","x;y;z",X1'),
    ];
    const text = [
      'Summary,Comment,Comment,Issue id',
      'Premier,,,X1',
      ...skipped,
      '"Ouvert"x,"10/Nov/26 9:15 AM;712020:ir;a",,X2',
      'Gardée,"11/Nov/26 2:00 PM;712020:cm;Merci",,X3',
    ].join('\n');
    const document = read(text, jiraOptions);
    const kept = document.items.find((item) => item.sourceId === 'X3');
    expect(kept?.comments).toEqual([
      {
        author: { value: '712020:cm', displayName: null, email: null },
        date: '2026-11-11',
        text: 'Merci',
      },
    ]);
    expect(kept?.omittedComments).toBe(0);
    expect(document.items.filter((item) => item.skip !== null)).toHaveLength(10_003);
    expect(
      document.items
        .filter((item) => item.skip !== null)
        .every((item) => item.comments.length === 0),
    ).toBe(true);
  });
});
