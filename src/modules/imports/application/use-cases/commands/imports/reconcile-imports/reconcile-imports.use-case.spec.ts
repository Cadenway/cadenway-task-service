import { describe, expect, it } from 'vitest';

import { ATELIER_NORD, CAMILLE, ImportScenario } from '../../../imports.fixture.js';

const CSV = 'Titre\nRefondre\n';

describe('ReconcileImports', () => {
  it('settles the analyses, runs and ready imports past their deadline, and only those', async () => {
    const scenario = new ImportScenario();
    const ready = await scenario.ready('csv', CSV);
    await scenario.cancel.execute({
      organizationId: ATELIER_NORD,
      actorUserId: CAMILLE,
      importId: ready,
      expectedVersions: null,
    });
    const analyzing = await scenario.created('csv', CSV);
    await expect(scenario.reconcile.execute({})).resolves.toEqual({ settled: 0 });
    scenario.work.advance(10 * 60_000);
    await expect(scenario.reconcile.execute({})).resolves.toEqual({ settled: 1 });
    expect(scenario.work.stored(analyzing).snapshot).toMatchObject({
      status: 'failed',
      failure: 'timed-out',
    });
    expect(scenario.work.stored(ready).snapshot.status).toBe('cancelled');

    const waiting = await scenario.ready('csv', CSV);
    scenario.work.advance(24 * 60 * 60_000);
    await expect(scenario.reconcile.execute({})).resolves.toEqual({ settled: 1 });
    const expired = scenario.work.stored(waiting).snapshot;
    expect(expired.status).toBe('expired');
    expect(scenario.work.jobs.at(-1)).toBe(`delete:${expired.uploadId}`);
  });

  it('starts no batch once its signal aborted', async () => {
    const scenario = new ImportScenario();
    await expect(scenario.reconcile.execute({ signal: AbortSignal.abort() })).rejects.toThrow();
  });
});
