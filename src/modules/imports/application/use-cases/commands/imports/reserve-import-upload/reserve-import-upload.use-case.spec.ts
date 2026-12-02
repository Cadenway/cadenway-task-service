import { describe, expect, it } from 'vitest';

import { ImportUploadError } from '../../../../../domain/errors/import/import-upload.error.js';
import { ATELIER_NORD, CAMILLE, HUGO, ImportScenario, LEA } from '../../../imports.fixture.js';

const declared = {
  organizationId: ATELIER_NORD,
  actorUserId: CAMILLE,
  source: 'csv' as const,
  fileName: ' export-projets.csv ',
  contentType: 'text/csv' as const,
  sizeBytes: 184_320,
};

describe('ReserveImportUpload', () => {
  it('reserves a five-minute transfer under the lock of the person', async () => {
    const scenario = new ImportScenario();
    const reservation = await scenario.reserve.execute(declared);
    expect(reservation).toMatchObject({
      fileName: 'export-projets.csv',
      contentType: 'text/csv',
      sizeBytes: 184_320,
      expiresAt: new Date('2026-11-08T10:17:00.000Z'),
    });
    expect(scenario.work.locks).toEqual([`actor:${ATELIER_NORD}:${CAMILLE}`]);
  });

  it('refuses a sixth unused reservation, and counts again once one lapsed', async () => {
    const scenario = new ImportScenario();
    for (let index = 0; index < 5; index += 1) await scenario.reserve.execute(declared);
    await expect(scenario.reserve.execute(declared)).rejects.toMatchObject({
      refusal: { reason: 'upload-limit-reached' },
    });
    scenario.work.advance(60 * 60_000);
    await expect(scenario.reserve.execute(declared)).resolves.toBeDefined();
  });

  it('refuses a guest and a person the copy does not hold', async () => {
    const scenario = new ImportScenario();
    await expect(
      scenario.reserve.execute({ ...declared, actorUserId: HUGO }),
    ).rejects.toMatchObject({
      refusal: { reason: 'role-forbidden' },
    });
    await expect(scenario.reserve.execute({ ...declared, actorUserId: LEA })).rejects.toMatchObject(
      {
        refusal: { reason: 'organization-not-found' },
      },
    );
  });

  it('refuses a file that does not fit its source', async () => {
    const scenario = new ImportScenario();
    await expect(
      scenario.reserve.execute({ ...declared, source: 'trello' }),
    ).rejects.toBeInstanceOf(ImportUploadError);
    expect(scenario.work.uploads.size).toBe(0);
  });
});
