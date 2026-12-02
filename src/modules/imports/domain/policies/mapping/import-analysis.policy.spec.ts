import { describe, expect, it } from 'vitest';

import { JIRA_EXPORT, PRODUIT_BOARD } from '../parsing/import-sources.fixture.js';
import { readSource } from '../parsing/source-reading.policy.js';
import type { ImportReadingOptions } from '../../value-objects/import/import-reading-options.value-object.js';
import type { ImportSpaceStatuses } from '../../value-objects/import/import-space-statuses.value-object.js';
import type { SourceDocument } from '../../value-objects/import/source-document.value-object.js';
import {
  analyzeDocument,
  MAX_ANALYSIS_VALUES,
  MAX_IMPORT_COMMENTS,
} from './import-analysis.policy.js';

const DEFAULTS: ImportSpaceStatuses = {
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

describe('analyzeDocument: a Trello board', () => {
  const analysis = analyzeDocument(
    documentOf(JSON.stringify(PRODUIT_BOARD), { source: 'trello' }),
    DEFAULTS,
  );

  it('counts what the run will create, skipped cards excluded', () => {
    expect(analysis).toMatchObject({
      taskCount: 3,
      subtaskCount: 0,
      commentCount: 2,
      checklistItemCount: 3,
      skippedCount: 3,
      attachmentCount: 1,
      lists: [{ sourceRef: '64b1f0c2a1', name: 'Produit', taskCount: 3 }],
      statusesOmitted: 0,
      membersOmitted: 0,
      columns: [],
    });
  });

  it('suggests a status for each Trello list, most used first', () => {
    expect(analysis.statuses).toEqual([
      { value: 'En cours', taskCount: 2, suggestedStatus: 'progress' },
      { value: 'À faire', taskCount: 1, suggestedStatus: 'todo' },
    ]);
  });

  it('lists card members and comment authors with their counts', () => {
    expect(analysis.members).toEqual([
      {
        value: 'camillemartin',
        displayName: 'Camille Martin',
        email: null,
        taskCount: 1,
        commentCount: 1,
      },
      { value: 'inesroux', displayName: 'Inès Roux', email: null, taskCount: 1, commentCount: 1 },
    ]);
  });
});

describe('analyzeDocument: a Jira export', () => {
  const analysis = analyzeDocument(documentOf(JIRA_EXPORT, { source: 'jira' }), DEFAULTS);

  it('counts sub-tasks apart and gives each project its tasks', () => {
    expect(analysis).toMatchObject({
      taskCount: 3,
      subtaskCount: 1,
      skippedCount: 1,
      lists: [
        { sourceRef: 'Atelier Nord', name: 'Atelier Nord', taskCount: 3 },
        { sourceRef: 'Marketing', name: 'Marketing', taskCount: 1 },
      ],
    });
  });

  it('uses the display name of an account id that comments without being assigned elsewhere', () => {
    expect(
      analysis.members.map((member) => [
        member.value,
        member.displayName,
        member.taskCount,
        member.commentCount,
      ]),
    ).toEqual([
      ['712020:cm', 'Camille Martin', 1, 1],
      ['712020:ir', 'Inès Roux', 1, 1],
    ]);
  });

  it('suggests statuses by name, then by category', () => {
    expect(analysis.statuses).toEqual([
      { value: 'In Progress', taskCount: 1, suggestedStatus: 'progress' },
      { value: 'To Do', taskCount: 1, suggestedStatus: 'todo' },
      { value: 'Closed', taskCount: 1, suggestedStatus: 'done' },
      { value: 'Backlog', taskCount: 1, suggestedStatus: 'backlog' },
    ]);
  });
});

describe('analyzeDocument: bounded lists', () => {
  it('keeps the 200 most used statuses and people and counts the others', () => {
    const rows = ['name,status,assignee'];
    for (let index = 0; index < MAX_ANALYSIS_VALUES + 5; index += 1)
      rows.push(`T,S${String(index)},P${String(index)}`);
    rows.push('T,S7,P7');
    const analysis = analyzeDocument(documentOf(rows.join('\n'), {}), DEFAULTS);
    expect(analysis.statuses).toHaveLength(MAX_ANALYSIS_VALUES);
    expect(analysis.statuses[0]).toEqual({ value: 'S7', taskCount: 2, suggestedStatus: null });
    expect(analysis.statusesOmitted).toBe(5);
    expect(analysis.members).toHaveLength(MAX_ANALYSIS_VALUES);
    expect(analysis.membersOmitted).toBe(5);
  });

  it('counts 20,000 comments at most', () => {
    const comments = Array.from({ length: 1_000 }, (_, index) => ({
      type: 'commentCard',
      date: '2026-11-10T08:00:00.000Z',
      data: { text: `c${String(index)}`, card: { id: 'c' } },
    }));
    const board = {
      name: 'Produit',
      lists: [{ id: 'l', name: 'À faire' }],
      cards: Array.from({ length: 21 }, (_, index) => ({
        id: index === 0 ? 'c' : `c${String(index)}`,
        name: 'T',
        idList: 'l',
      })),
      actions: Array.from({ length: 21 }, (_, card) =>
        comments.map((comment) => ({
          ...comment,
          data: { ...comment.data, card: { id: card === 0 ? 'c' : `c${String(card)}` } },
        })),
      ).flat(),
    };
    expect(
      analyzeDocument(documentOf(JSON.stringify(board), { source: 'trello' }), DEFAULTS)
        .commentCount,
    ).toBe(MAX_IMPORT_COMMENTS);
  });
});
