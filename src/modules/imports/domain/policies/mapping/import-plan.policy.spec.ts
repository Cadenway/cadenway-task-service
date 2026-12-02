import { describe, expect, it } from 'vitest';

import { ADVERSARIAL_CSV, JIRA_EXPORT, PRODUIT_BOARD } from '../parsing/import-sources.fixture.js';
import { readSource } from '../parsing/source-reading.policy.js';
import type { ImportMapping } from '../../value-objects/import/import-mapping.value-object.js';
import type { ImportReadingOptions } from '../../value-objects/import/import-reading-options.value-object.js';
import type { ImportSpaceStatuses } from '../../value-objects/import/import-space-statuses.value-object.js';
import type { ImportWriteContext } from '../../value-objects/import/import-write-context.value-object.js';
import type { SourceDocument } from '../../value-objects/import/source-document.value-object.js';
import { analyzeDocument } from './import-analysis.policy.js';
import { cancelReasonOf, commentBody, planImport } from './import-plan.policy.js';

const CAMILLE = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';
const INES = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b31';

const STATUSES: ImportSpaceStatuses = {
  triage: { name: null, hidden: false },
  backlog: { name: null, hidden: false },
  todo: { name: null, hidden: false },
  progress: { name: null, hidden: false },
  review: { name: null, hidden: false },
  testing: { name: null, hidden: false },
  waiting: { name: null, hidden: false },
  blocked: { name: null, hidden: false },
  done: { name: null, hidden: false },
  cancelled: { name: null, hidden: false },
};

const NO_MAPPING: ImportMapping = { statusMapping: [], memberMapping: [] };

function documentOf(text: string, options: Partial<ImportReadingOptions>): SourceDocument {
  const reading = readSource(new TextEncoder().encode(text), {
    source: 'csv',
    fileName: 'export-projets.csv',
    timeZone: 'Europe/Paris',
    dateOrder: 'day-first',
    columnFields: null,
    ...options,
  });
  if (reading.kind !== 'read') throw new Error(reading.failure);
  return reading.document;
}

function context(overrides: Partial<ImportWriteContext> = {}): ImportWriteContext {
  return {
    source: 'csv',
    statuses: STATUSES,
    eligibleUserIds: new Set([CAMILLE, INES]),
    ...overrides,
  };
}

describe('planImport: a Trello board', () => {
  const document = documentOf(JSON.stringify(PRODUIT_BOARD), { source: 'trello' });
  const analysis = analyzeDocument(document, STATUSES);
  const plan = planImport(
    document,
    analysis,
    {
      statusMapping: [],
      memberMapping: [{ value: 'camillemartin', userId: CAMILLE.toUpperCase() }],
    },
    context({ source: 'trello' }),
  );

  it('creates one task per kept card, in board order, with its fields', () => {
    expect(plan.tasks.map((task) => task.name)).toEqual([
      'Préparer la démo',
      'Refondre l’écran de connexion SSO',
      'Écrire la doc SSO',
    ]);
    expect(plan.tasks[1]).toMatchObject({
      listIndex: 0,
      parentIndex: null,
      status: 'progress',
      priority: 'moyenne',
      assigneeIds: [CAMILLE],
      labels: ['Auth', 'green'],
      dueDate: '2026-11-20',
      startDate: '2026-11-10',
      checklist: [
        { text: 'Maquette', done: true },
        { text: 'Bouton Google', done: true },
        { text: 'Recette', done: false },
      ],
      comments: [
        '**Inès Roux**, 2026-11-10:\n\nMaquette @camillemartin validée',
        '**Camille Martin**, 2026-11-11:\n\nJe reprends demain',
      ],
    });
  });

  it('reports every card in source order, an unmapped member and a dropped attachment', () => {
    expect(plan.report.map((row) => [row.sourceRef, row.outcome, row.code, row.taskIndex])).toEqual(
      [
        ['Todo0001', 'created', null, 0],
        ['Blank001', 'skipped', 'name-missing', null],
        ['Abc12345', 'created', null, 1],
        ['KdP0qL2x', 'adjusted', 'member-unmatched', 2],
        ['KdP0qL2x', 'adjusted', 'attachment-dropped', 2],
        ['Zx81mN0a', 'skipped', 'archived', null],
        ['Old00001', 'skipped', 'archived', null],
      ],
    );
    expect([plan.skippedCount, plan.adjustedCount]).toEqual([3, 1]);
  });

  it('does not assign an account that left or became a guest before the write', () => {
    const late = planImport(
      document,
      analysis,
      { statusMapping: [], memberMapping: [{ value: 'camillemartin', userId: CAMILLE }] },
      context({ source: 'trello', eligibleUserIds: new Set() }),
    );
    expect(late.tasks[1]?.assigneeIds).toEqual([]);
    expect(
      late.report
        .filter((row) => row.code === 'member-no-longer-eligible')
        .map((row) => row.sourceRef),
    ).toEqual(['Abc12345']);
  });

  it('falls back to todo with the source value as a label when a status was hidden since', () => {
    const hidden = planImport(document, analysis, NO_MAPPING, {
      ...context({ source: 'trello' }),
      statuses: { ...STATUSES, progress: { name: null, hidden: true } },
    });
    expect(hidden.tasks[1]).toMatchObject({
      status: 'todo',
      labels: ['En cours', 'Auth', 'green'],
    });
    expect(hidden.report.find((row) => row.sourceRef === 'Abc12345')?.code).toBe('status-hidden');
  });
});

describe('planImport: a Jira export', () => {
  const document = documentOf(JIRA_EXPORT, { source: 'jira' });
  const analysis = analyzeDocument(document, STATUSES);
  const plan = planImport(
    document,
    analysis,
    {
      statusMapping: [{ value: 'Closed', status: 'cancelled' }],
      memberMapping: [
        { value: '712020:cm', userId: CAMILLE },
        { value: '712020:ir', userId: INES },
      ],
    },
    context({ source: 'jira' }),
  );

  it('creates a sub-task under its parent in the parent list', () => {
    expect(plan.tasks.map((task) => [task.name, task.parentIndex, task.listIndex])).toEqual([
      ['Refondre l’écran de connexion SSO', null, 0],
      ['Ajouter le bouton Google', 0, 0],
      ['Doublon du ticket SSO', null, 0],
      ['Campagne de lancement', null, 1],
    ]);
  });

  it('maps priority, estimate, labels and the resolution of a cancelled issue', () => {
    expect(plan.tasks[0]).toMatchObject({
      priority: 'haute',
      estimateMinutes: 480,
      labels: ['Auth', 'Front'],
    });
    expect(plan.tasks[2]).toMatchObject({
      status: 'cancelled',
      cancelReason: 'duplicate',
      priority: 'basse',
      assigneeIds: [INES],
    });
    expect(plan.tasks[3]).toMatchObject({
      status: 'backlog',
      priority: 'haute',
      dueDate: '2026-12-03',
    });
  });

  it('dates Jira comments and names their author from the analysis', () => {
    expect(plan.tasks[0]?.comments).toEqual([
      '**Inès Roux**, 2026-11-10:\n\nMaquette validée',
      '**Camille Martin**, 2026-11-11:\n\nMerci, je reprends',
    ]);
  });
});

describe('planImport: adversarial CSV rows', () => {
  const document = documentOf(ADVERSARIAL_CSV, {});
  const analysis = analyzeDocument(document, STATUSES);
  const plan = planImport(document, analysis, NO_MAPPING, context());

  it('adjusts unreadable values and an unmatched status, and keeps a cycle at the top level', () => {
    const rows = plan.report.map((row) => [row.line, row.outcome, row.code]);
    expect(rows).toEqual([
      [2, 'adjusted', 'member-unmatched'],
      [3, 'adjusted', 'status-unmatched'],
      [3, 'adjusted', 'date-unreadable'],
      [3, 'adjusted', 'estimate-unreadable'],
      [4, 'adjusted', 'parent-missing'],
      [5, 'adjusted', 'parent-missing'],
      [6, 'created', null],
      [7, 'skipped', 'duplicate-source-id'],
      [8, 'created', null],
      [9, 'skipped', 'name-missing'],
    ]);
    expect(plan.tasks[1]).toMatchObject({
      status: 'todo',
      labels: ['Peut-être'],
      dueDate: null,
      estimateMinutes: null,
    });
    expect(plan.tasks[0]).toMatchObject({ estimateMinutes: 90, dueDate: '2026-11-12' });
    expect(plan.tasks.find((task) => task.name === 'Caché')).toMatchObject({
      status: 'cancelled',
      cancelReason: 'obsolete',
    });
  });

  it('keeps the source references as found, U+0000 aside, for the report to encode', () => {
    expect(plan.report[0]?.sourceRef).toBe('=HYPERLINK("https://example.com","clic")');
    expect(plan.report[8]?.sourceRef).toBe("=cmd|' /C calc'!A0");
  });
});

describe('planImport: bounds of a task', () => {
  it('cuts names, descriptions, labels, checklists and comments and reports each cut', () => {
    const board = {
      name: 'Produit',
      lists: [{ id: 'l', name: 'À faire' }],
      cards: [
        {
          id: 'c',
          shortLink: 'Long0001',
          name: 'N'.repeat(301),
          desc: 'D'.repeat(50_001),
          idList: 'l',
          labels: Array.from({ length: 22 }, (_, index) => ({
            name: `L${String(index)}${'x'.repeat(index === 0 ? 40 : 0)}`,
          })),
        },
      ],
      checklists: [
        {
          idCard: 'c',
          checkItems: Array.from({ length: 101 }, (_, index) => ({
            name: index === 0 ? 'C'.repeat(301) : `I${String(index)}`,
            pos: index,
          })),
        },
      ],
      actions: [
        {
          type: 'commentCard',
          date: '2026-11-10T08:00:00Z',
          data: { text: 'T'.repeat(5_000), card: { id: 'c' } },
        },
      ],
    };
    const document = documentOf(JSON.stringify(board), { source: 'trello' });
    const plan = planImport(
      document,
      analyzeDocument(document, STATUSES),
      NO_MAPPING,
      context({ source: 'trello' }),
    );
    const [task] = plan.tasks;
    expect(task?.name).toHaveLength(300);
    expect(task?.description).toHaveLength(50_000);
    expect(task?.labels).toHaveLength(20);
    expect(task?.labels[0]).toHaveLength(32);
    expect(task?.checklist).toHaveLength(100);
    expect(task?.checklist[0]?.text).toHaveLength(300);
    expect(task?.comments[0]).toHaveLength(5_000);
    expect(plan.report.map((row) => row.code)).toEqual([
      'name-truncated',
      'description-truncated',
      'label-truncated',
      'label-limit',
      'checklist-item-truncated',
      'checklist-limit',
      'comment-truncated',
    ]);
  });

  it('reports comment-limit on the cards whose comments the reader left out', () => {
    const board = {
      name: 'Produit',
      lists: [{ id: 'l', name: 'À faire' }],
      cards: [
        { id: 'a', shortLink: 'Card000A', name: 'A', idList: 'l', pos: 1 },
        { id: 'b', shortLink: 'Card000B', name: 'B', idList: 'l', pos: 2 },
      ],
      actions: ['a', 'b'].flatMap((card) =>
        Array.from({ length: 10_001 }, (_, index) => ({
          type: 'commentCard',
          date: '2026-11-10T08:00:00Z',
          data: { text: `c${String(index)}`, card: { id: card } },
        })),
      ),
    };
    const document = documentOf(JSON.stringify(board), { source: 'trello' });
    const plan = planImport(
      document,
      analyzeDocument(document, STATUSES),
      NO_MAPPING,
      context({ source: 'trello' }),
    );
    expect(plan.tasks.map((task) => task.comments.length)).toEqual([10_001, 9_999]);
    expect(plan.report.map((row) => [row.sourceRef, row.code])).toEqual([
      ['Card000A', null],
      ['Card000B', 'comment-limit'],
    ]);
  });

  it('drops a start date without a due date or after it', () => {
    const document = documentOf(
      'name;start;due\nA;12/11/2026;\nB;13/11/2026;12/11/2026\nC;10/11/2026;12/11/2026',
      {},
    );
    const plan = planImport(document, analyzeDocument(document, STATUSES), NO_MAPPING, context());
    expect(plan.tasks.map((task) => [task.startDate, task.dueDate])).toEqual([
      [null, null],
      [null, '2026-11-12'],
      ['2026-11-10', '2026-11-12'],
    ]);
    expect(plan.report.map((row) => row.code)).toEqual([
      'date-unreadable',
      'date-unreadable',
      null,
    ]);
  });
});

describe('cancelReasonOf and commentBody', () => {
  it('maps Jira resolutions to cancel reasons', () => {
    expect(cancelReasonOf('Duplicate')).toBe('duplicate');
    expect(cancelReasonOf("Won't Fix")).toBe('wontdo');
    expect(cancelReasonOf('Won’t Do')).toBe('wontdo');
    expect(cancelReasonOf(null)).toBe('obsolete');
  });

  it('writes a header without a date when the source date cannot be read', () => {
    expect(commentBody({ author: null, date: null, text: ' ok ' }, new Map())).toEqual({
      body: '**?**:\n\nok',
      truncated: false,
    });
  });
});
