import { describe, expect, it } from 'vitest';

import { UNCHANGED_SPACE_STATUSES } from '../../../../../domain/value-objects/import/import-space-statuses.value-object.js';
import {
  ATELIER_NORD,
  CAMILLE,
  HUGO,
  INES,
  ImportScenario,
  LEA,
} from '../../../imports.fixture.js';

const CSV = 'Titre;Statut;Assigné\nRefondre l’écran;En cours;cm\nTester;Bloqué;ir\n';

function start(
  importId: string,
  mapping: { statusMapping?: unknown[]; memberMapping?: unknown[] } = {},
) {
  return {
    organizationId: ATELIER_NORD,
    actorUserId: CAMILLE,
    importId,
    expectedVersions: null,
    mapping: {
      statusMapping: (mapping.statusMapping ?? []) as never[],
      memberMapping: (mapping.memberMapping ?? []) as never[],
    },
  };
}

describe('StartImport', () => {
  it('queues a ready import with its mapping and enqueues its run', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('csv', CSV);
    const mapping = {
      statusMapping: [{ value: 'Bloqué', status: 'blocked' }],
      memberMapping: [{ value: 'cm', userId: CAMILLE }],
    };
    const queued = await scenario.start.execute(start(importId, mapping));
    expect(queued).toMatchObject({
      status: 'queued',
      mapping,
      progress: { done: 0, total: 2 },
      version: 3,
    });
    expect(scenario.work.jobs.at(-1)).toBe(`run:${importId}`);
    expect(scenario.spaces.calls.at(-1)).toEqual({ spaceId: queued.spaceId, lock: true });
    await expect(scenario.start.execute(start(importId, mapping))).resolves.toMatchObject({
      version: 3,
    });
    await expect(scenario.start.execute(start(importId))).rejects.toMatchObject({
      refusal: { reason: 'already-started' },
    });
  });

  it('refuses values the analysis does not list', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('csv', CSV);
    await expect(
      scenario.start.execute(
        start(importId, { statusMapping: [{ value: 'Inconnu', status: 'todo' }] }),
      ),
    ).rejects.toMatchObject({ refusal: { reason: 'mapping-invalid' } });
  });

  it('refuses mapped accounts that are not current members other than guests', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('csv', CSV);
    await expect(
      scenario.start.execute(
        start(importId, {
          memberMapping: [
            { value: 'cm', userId: HUGO },
            { value: 'ir', userId: LEA },
          ],
        }),
      ),
    ).rejects.toMatchObject({ refusal: { reason: 'member-invalid', userIds: [HUGO, LEA] } });
    await expect(
      scenario.start.execute(start(importId, { memberMapping: [{ value: 'ir', userId: INES }] })),
    ).resolves.toMatchObject({ status: 'queued' });
  });

  it('refuses a mapping to a status the space no longer uses', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('csv', CSV);
    scenario.spaces.statuses = {
      ...UNCHANGED_SPACE_STATUSES,
      blocked: { name: null, hidden: true },
    };
    await expect(
      scenario.start.execute(
        start(importId, { statusMapping: [{ value: 'Bloqué', status: 'blocked' }] }),
      ),
    ).rejects.toMatchObject({
      refusal: { reason: 'status-hidden', statuses: ['blocked'], values: ['Bloqué'] },
    });
  });

  it('rechecks edit on the space', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('csv', CSV);
    scenario.spaces.role = 'view';
    await expect(scenario.start.execute(start(importId))).rejects.toMatchObject({
      refusal: { reason: 'role-insufficient', role: 'view' },
    });
  });

  it('refuses an import still analyzing, and a stale If-Match', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.created('csv', CSV);
    await expect(scenario.start.execute(start(importId))).rejects.toMatchObject({
      refusal: { reason: expect.any(String) as string },
    });
    await expect(
      scenario.start.execute({ ...start(importId), expectedVersions: [7] }),
    ).rejects.toMatchObject({ refusal: { reason: 'version-mismatch', version: 1 } });
  });

  it('answers an import of another person as not found', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('csv', CSV);
    await expect(
      scenario.start.execute({ ...start(importId), actorUserId: INES }),
    ).rejects.toMatchObject({
      refusal: { reason: 'import-not-found' },
    });
  });

  it('commits the expiry of an import left ready 24 hours, then refuses to start it', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('csv', CSV);
    scenario.work.advance(24 * 60 * 60_000);
    await expect(scenario.start.execute(start(importId))).rejects.toMatchObject({
      refusal: { reason: 'ended', status: 'expired' },
    });
    const expired = scenario.work.stored(importId).snapshot;
    expect(expired.status).toBe('expired');
    expect(scenario.work.jobs.at(-1)).toBe(`delete:${expired.uploadId}`);
  });

  it('commits the time-out of a run older than ten minutes, then refuses to cancel it', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('csv', CSV);
    await scenario.start.execute(start(importId));
    scenario.work.advance(10 * 60_000);
    await expect(
      scenario.cancel.execute({ ...start(importId), expectedVersions: null }),
    ).rejects.toMatchObject({ refusal: { reason: 'not-cancellable', status: 'failed' } });
    expect(scenario.work.stored(importId).snapshot).toMatchObject({
      status: 'failed',
      failure: 'timed-out',
    });
  });

  it('commits the expiry before refusing a column re-analysis and a report', async () => {
    const scenario = new ImportScenario();
    const importId = await scenario.ready('csv', CSV);
    scenario.work.advance(24 * 60 * 60_000);
    await expect(
      scenario.remap.execute({
        ...start(importId),
        columnMapping: [{ index: 0, field: 'name' }],
      }),
    ).rejects.toMatchObject({ refusal: { reason: 'ended', status: 'expired' } });
    expect(scenario.work.stored(importId).snapshot.status).toBe('expired');
    await expect(
      scenario.report.execute({ organizationId: ATELIER_NORD, actorUserId: CAMILLE, importId }),
    ).rejects.toMatchObject({ refusal: { reason: 'report-unavailable', status: 'expired' } });
  });
});
