import { describe, expect, it } from 'vitest';

import { UNCHANGED_SPACE_STATUSES } from '../../../../../domain/value-objects/import/import-space-statuses.value-object.js';
import { ATELIER_NORD, ImportScenario } from '../../../imports.fixture.js';

const CSV =
  'Titre;Statut;Assigné\nRefondre l’écran;En cours;camille.martin@ateliernord.fr\nTester;Bloqué;\n';

describe('AnalyzeImport', () => {
  it('stores the analysis of the file for the statuses the space uses', async () => {
    const scenario = new ImportScenario();
    scenario.spaces.statuses = {
      ...UNCHANGED_SPACE_STATUSES,
      blocked: { name: null, hidden: true },
    };
    const importId = await scenario.ready('csv', CSV);
    const ready = scenario.work.stored(importId).snapshot;
    expect(ready).toMatchObject({ status: 'ready', version: 2 });
    expect(ready.analysis).toMatchObject({
      taskCount: 2,
      statuses: [
        { value: 'En cours', taskCount: 1, suggestedStatus: 'progress' },
        { value: 'Bloqué', taskCount: 1, suggestedStatus: null },
      ],
      members: [{ value: 'camille.martin@ateliernord.fr', email: 'camille.martin@ateliernord.fr' }],
    });
  });

  it('fails the import with file-missing when Storage does not have the file', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.created('csv', CSV);
    scenario.storage.files.clear();
    await scenario.analyze.execute({
      organizationId: ATELIER_NORD,
      importId,
      generation: 1,
      lastAttempt: false,
    });
    const failed = scenario.work.stored(importId).snapshot;
    expect(failed).toMatchObject({ status: 'failed', failure: 'file-missing', analysis: null });
    expect(scenario.work.jobs.at(-1)).toBe(`delete:${failed.uploadId}`);
  });

  it('fails the import with the reading failure of the file', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('trello', '{"name":"Produit"}');
    expect(scenario.work.stored(importId).snapshot).toMatchObject({
      status: 'failed',
      failure: 'format-unrecognized',
    });
  });

  it('retries a Storage error and fails with internal-error on the last attempt', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.created('csv', CSV);
    scenario.storage.failing = true;
    const job = { organizationId: ATELIER_NORD, importId, generation: 1 };
    await expect(scenario.analyze.execute({ ...job, lastAttempt: false })).rejects.toThrow(
      /Storage/u,
    );
    expect(scenario.work.stored(importId).snapshot.status).toBe('analyzing');
    await scenario.analyze.execute({ ...job, lastAttempt: true });
    expect(scenario.work.stored(importId).snapshot).toMatchObject({
      status: 'failed',
      failure: 'internal-error',
    });
  });

  it('changes nothing for a job of an earlier generation or a cancelled import', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.created('csv', CSV);
    await scenario.cancel.execute({
      organizationId: ATELIER_NORD,
      actorUserId: scenario.work.stored(importId).snapshot.createdBy,
      importId,
      expectedVersions: null,
    });
    const before = scenario.work.stored(importId);
    await scenario.analyze.execute({
      organizationId: ATELIER_NORD,
      importId,
      generation: 1,
      lastAttempt: true,
    });
    expect(scenario.work.stored(importId)).toBe(before);
  });
});
