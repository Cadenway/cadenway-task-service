import { describe, expect, it } from 'vitest';

import { ImportStateError } from '../../../../../domain/errors/import/import-state.error.js';
import { ATELIER_NORD, CAMILLE, INES, ImportScenario } from '../../../imports.fixture.js';

const CSV = 'id;Titre\n=1+1;Refondre\n';

const person = { organizationId: ATELIER_NORD, actorUserId: CAMILLE };

describe('ListImports, GetImport, RemapImportColumns, CancelImport and GetImportReport', () => {
  it('lists the person imports newest first, page after page', async () => {
    const scenario = new ImportScenario();
    const first = await scenario.created('csv', CSV);
    await scenario.cancel.execute({ ...person, importId: first, expectedVersions: null });
    scenario.work.advance(1_000);
    const second = await scenario.created('csv', CSV);
    const page = await scenario.list.execute({ ...person, after: null, limit: 1 });
    expect(page.items.map((item) => item.id)).toEqual([second]);
    expect(page.next).not.toBeNull();
    const next = await scenario.list.execute({ ...person, after: page.next, limit: 1 });
    expect(next).toMatchObject({ items: [{ id: first, status: 'cancelled' }], next: null });
    expect(
      (await scenario.list.execute({ ...person, actorUserId: INES, after: null, limit: 5 })).items,
    ).toEqual([]);
  });

  it('shows an analysis that outlived its ten minutes as timed out, and hides it after 30 days', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.created('csv', CSV);
    scenario.work.advance(10 * 60_000);
    await expect(scenario.get.execute({ ...person, importId })).resolves.toMatchObject({
      status: 'failed',
      failure: { code: 'timed-out' },
    });
    scenario.work.advance(30 * 24 * 60 * 60_000);
    await expect(scenario.get.execute({ ...person, importId })).rejects.toMatchObject({
      refusal: { reason: 'import-not-found' },
    });
  });

  it('re-analyzes a CSV import with other columns, unchanged for the same fields', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('csv', CSV);
    const same = await scenario.remap.execute({
      ...person,
      importId,
      expectedVersions: null,
      columnMapping: [
        { index: 0, field: 'sourceId' },
        { index: 1, field: 'name' },
      ],
    });
    expect(same).toMatchObject({ status: 'ready', version: 2 });
    const remapped = await scenario.remap.execute({
      ...person,
      importId,
      expectedVersions: [2],
      columnMapping: [{ index: 1, field: 'name' }],
    });
    expect(remapped).toMatchObject({ status: 'analyzing', analysis: null, version: 3 });
    expect(scenario.work.jobs.at(-1)).toBe(`analyze:${importId}:2`);
    await scenario.analyze.execute({
      organizationId: ATELIER_NORD,
      importId,
      generation: 2,
      lastAttempt: false,
    });
    expect(
      scenario.work.stored(importId).snapshot.analysis?.columns.map((column) => column.field),
    ).toEqual([null, 'name']);
  });

  it('refuses column mapping for a Trello import', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready(
      'trello',
      '{"name":"Produit","lists":[],"cards":[{"name":"A"}]}',
    );
    await expect(
      scenario.remap.execute({
        ...person,
        importId,
        expectedVersions: null,
        columnMapping: [{ index: 0, field: 'name' }],
      }),
    ).rejects.toMatchObject({ refusal: { reason: 'mapping-invalid' } });
  });

  it('writes the report of a completed import and refuses it otherwise', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('csv', CSV);
    await expect(scenario.report.execute({ ...person, importId })).rejects.toBeInstanceOf(
      ImportStateError,
    );
    await scenario.start.execute({
      ...person,
      importId,
      expectedVersions: null,
      mapping: { statusMapping: [], memberMapping: [] },
    });
    await scenario.run.execute({ organizationId: ATELIER_NORD, importId, lastAttempt: false });
    await expect(scenario.report.execute({ ...person, importId })).resolves.toBe(
      '\uFEFFsourceRef;line;outcome;code;taskKey\n"\'=1+1";2;created;;PRO-4\n',
    );
    await expect(
      scenario.cancel.execute({ ...person, importId, expectedVersions: null }),
    ).rejects.toMatchObject({
      reason: 'not-cancellable',
    });
  });
});
