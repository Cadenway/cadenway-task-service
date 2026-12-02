import { describe, expect, it } from 'vitest';

import type { ImportAnalysis } from '../../value-objects/import/import-analysis.value-object.js';
import type { ImportSpaceStatuses } from '../../value-objects/import/import-space-statuses.value-object.js';
import type { SourceColumn } from '../../value-objects/import/source-column.value-object.js';
import {
  checkColumnMapping,
  checkStartMapping,
  hiddenMappedStatuses,
  sameColumnFields,
  sameMapping,
} from './import-mapping.policy.js';

const COLUMNS: readonly SourceColumn[] = [
  { index: 0, header: 'Titre', field: 'name', samples: [] },
  { index: 1, header: 'Statut', field: 'status', samples: [] },
  { index: 2, header: 'Client', field: null, samples: [] },
  { index: 3, header: 'Tags', field: 'labels', samples: [] },
];

const CAMILLE = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';

describe('checkColumnMapping: the fields of a column re-analysis', () => {
  it('accepts one name, repeated labels and an unchanged reading', () => {
    expect(
      checkColumnMapping('csv', COLUMNS, [
        { index: 0, field: 'name' },
        { index: 2, field: 'labels' },
        { index: 3, field: 'labels' },
      ]),
    ).toEqual([]);
  });

  it('refuses every column mapping of a Trello import', () => {
    expect(
      checkColumnMapping('trello', [], [{ index: 0, field: 'name' }]).map((issue) => issue.code),
    ).toEqual(['columns-not-applicable']);
  });

  it('reports unknown and repeated indexes, a missing name, a repeated field and a Jira-only field', () => {
    expect(
      checkColumnMapping('csv', COLUMNS, [
        { index: 7, field: 'status' },
        { index: 1, field: 'status' },
        { index: 1, field: 'description' },
        { index: 2, field: 'comment' },
      ]),
    ).toEqual([
      {
        path: '/columnMapping/0/index',
        code: 'unknown-index',
        message: expect.any(String) as string,
      },
      {
        path: '/columnMapping/1/field',
        code: 'duplicate-field',
        message: expect.any(String) as string,
      },
      {
        path: '/columnMapping/2/index',
        code: 'duplicate-index',
        message: expect.any(String) as string,
      },
      {
        path: '/columnMapping/3/field',
        code: 'field-not-allowed',
        message: expect.any(String) as string,
      },
      { path: '/columnMapping', code: 'name-required', message: expect.any(String) as string },
    ]);
  });

  it('accepts the Jira-only fields for a Jira import', () => {
    expect(
      checkColumnMapping('jira', COLUMNS, [
        { index: 0, field: 'name' },
        { index: 2, field: 'comment' },
        { index: 3, field: 'comment' },
      ]),
    ).toEqual([]);
  });

  it('tells whether a mapping reads the columns as they already are, whatever its order', () => {
    expect(
      sameColumnFields(COLUMNS, [
        { index: 3, field: 'labels' },
        { index: 0, field: 'name' },
        { index: 1, field: 'status' },
      ]),
    ).toBe(true);
    expect(sameColumnFields(COLUMNS, [{ index: 0, field: 'name' }])).toBe(false);
  });
});

describe('checkStartMapping, hiddenMappedStatuses and sameMapping', () => {
  const analysis = {
    statuses: [{ value: 'À faire', taskCount: 1, suggestedStatus: 'todo' }],
    members: [
      { value: 'camillemartin', displayName: null, email: null, taskCount: 1, commentCount: 0 },
    ],
  } as unknown as ImportAnalysis;

  it('refuses a value absent from the analysis or given twice', () => {
    expect(
      checkStartMapping(analysis, {
        statusMapping: [
          { value: 'À faire', status: 'todo' },
          { value: 'À faire', status: 'backlog' },
          { value: 'Inconnu', status: 'done' },
        ],
        memberMapping: [{ value: 'hugo', userId: CAMILLE }],
      }).map((issue) => [issue.path, issue.code]),
    ).toEqual([
      ['/statusMapping/1/value', 'duplicate-value'],
      ['/statusMapping/2/value', 'unknown-value'],
      ['/memberMapping/0/value', 'unknown-value'],
    ]);
  });

  it('names the hidden statuses and the values mapped to them', () => {
    const statuses = { blocked: { name: null, hidden: true }, todo: { name: null, hidden: false } };
    expect(
      hiddenMappedStatuses(
        {
          statusMapping: [
            { value: 'Bloqué', status: 'blocked' },
            { value: 'À faire', status: 'todo' },
            { value: 'Stuck', status: 'blocked' },
          ],
          memberMapping: [],
        },
        statuses as unknown as ImportSpaceStatuses,
      ),
    ).toEqual({ statuses: ['blocked'], values: ['Bloqué', 'Stuck'] });
  });

  it('compares two start bodies whatever the order of their pairs and the case of the ids', () => {
    expect(
      sameMapping(
        {
          statusMapping: [
            { value: 'A', status: 'todo' },
            { value: 'B', status: 'done' },
          ],
          memberMapping: [{ value: 'cm', userId: CAMILLE.toUpperCase() }],
        },
        {
          statusMapping: [
            { value: 'B', status: 'done' },
            { value: 'A', status: 'todo' },
          ],
          memberMapping: [{ value: 'cm', userId: CAMILLE }],
        },
      ),
    ).toBe(true);
    expect(
      sameMapping(
        { statusMapping: [], memberMapping: [] },
        { statusMapping: [{ value: 'A', status: 'todo' }], memberMapping: [] },
      ),
    ).toBe(false);
  });
});
