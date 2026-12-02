import { describe, expect, it } from 'vitest';

import { ATELIER_NORD, CAMILLE, INES, ImportScenario, PRODUIT } from '../../../imports.fixture.js';

const CSV = 'Titre;Statut\nRefondre l’écran;En cours\n';

function creation(uploadId: string, actorUserId: string = CAMILLE) {
  return {
    organizationId: ATELIER_NORD,
    actorUserId,
    uploadId,
    spaceId: PRODUIT,
    timeZone: 'Europe/Paris',
    dateOrder: 'day-first' as const,
  };
}

describe('CreateImport', () => {
  it('creates the import analyzing, consumes the reservation and enqueues its analysis', async () => {
    const scenario = new ImportScenario();
    const uploadId = await scenario.upload('csv', CSV);
    const created = await scenario.create.execute(creation(uploadId));
    expect(created).toMatchObject({
      source: 'csv',
      fileName: 'export-projets.csv',
      spaceId: PRODUIT,
      status: 'analyzing',
      analysis: null,
      version: 1,
      expiresAt: new Date('2026-11-08T10:22:00.000Z'),
    });
    expect(scenario.work.uploads.get(uploadId)?.importId).toBe(created.id);
    expect(scenario.work.jobs).toEqual([`analyze:${created.id}:1`]);
  });

  it('refuses a space the person does not see or cannot edit', async () => {
    const scenario = new ImportScenario();
    const uploadId = await scenario.upload('csv', CSV);
    scenario.spaces.role = 'unseen';
    await expect(scenario.create.execute(creation(uploadId))).rejects.toMatchObject({
      refusal: { reason: 'space-not-found' },
    });
    scenario.spaces.role = 'comment';
    await expect(scenario.create.execute(creation(uploadId))).rejects.toMatchObject({
      refusal: { reason: 'role-insufficient', role: 'comment' },
    });
  });

  it('refuses a foreign, lapsed or used reservation', async () => {
    const scenario = new ImportScenario();
    const ines = await scenario.upload('csv', CSV, INES);
    await expect(scenario.create.execute(creation(ines))).rejects.toMatchObject({
      refusal: { reason: 'upload-not-found' },
    });
    const lapsed = await scenario.upload('csv', CSV);
    scenario.work.advance(60 * 60_000);
    await expect(scenario.create.execute(creation(lapsed))).rejects.toMatchObject({
      refusal: { reason: 'upload-not-found' },
    });
    const used = await scenario.upload('csv', CSV);
    const created = await scenario.create.execute(creation(used));
    await scenario.cancel.execute({
      ...creation(used),
      importId: created.id,
      expectedVersions: null,
    });
    await expect(scenario.create.execute(creation(used))).rejects.toMatchObject({
      refusal: { reason: 'upload-used' },
    });
  });

  it('refuses a second active import, until the first one timed out', async () => {
    const scenario = new ImportScenario();
    const first = await scenario.created('csv', CSV);
    const second = await scenario.upload('csv', CSV);
    await expect(scenario.create.execute(creation(second))).rejects.toMatchObject({
      refusal: { reason: 'already-active', importId: first },
    });
    scenario.work.advance(10 * 60_000);
    await expect(scenario.create.execute(creation(second))).resolves.toMatchObject({
      status: 'analyzing',
    });
    expect(scenario.work.stored(first).snapshot).toMatchObject({
      status: 'failed',
      failure: 'timed-out',
    });
    expect(scenario.work.jobs).toContain(`delete:${scenario.work.stored(first).snapshot.uploadId}`);
  });
});
