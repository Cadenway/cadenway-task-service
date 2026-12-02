import { describe, expect, it, vi } from 'vitest';

import { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import type { DeletedOrganizationPage } from '../../../../models/recovery/deleted-organization-page.model.js';
import type { DeletedOrganizationsSource } from '../../../../ports/outbound/organizations/recovery/deleted-organizations-source.port.js';
import { atelierNord, deletionMemory } from '../../../organization-deletion.fixture.js';
import { RecoverDeletedOrganizations } from './recover-deleted-organizations.use-case.js';

const studioPivot = '019a5f40-2b6d-7e1a-8c3f-5d7e9a1b3c50';
const deletedAt = new Date('2026-11-20T03:00:00.000Z');
const now = new Date('2026-12-02T10:00:00.000Z');
const hourAgo = new Date('2026-12-02T09:00:00.000Z');
const twoDaysAgo = new Date('2026-11-30T10:00:00.000Z');

function source(pages: Readonly<Record<string, DeletedOrganizationPage>>, configured = true) {
  const page = vi.fn((cursor: string | null): Promise<DeletedOrganizationPage> => {
    const found = pages[cursor ?? 'first'];
    if (found === undefined) return Promise.reject(new Error(`No page ${String(cursor)}.`));
    return Promise.resolve(found);
  });
  const adapter: DeletedOrganizationsSource = { isConfigured: () => configured, page };
  return { adapter, page };
}

function recovery(
  memory: ReturnType<typeof deletionMemory>,
  adapter: DeletedOrganizationsSource,
): RecoverDeletedOrganizations {
  return new RecoverDeletedOrganizations(memory.work, adapter, () => now);
}

describe('RecoverDeletedOrganizations', () => {
  it('reads nothing without the origin or the signing key of organization-service', async () => {
    const memory = deletionMemory();
    const { adapter, page } = source({}, false);

    await expect(recovery(memory, adapter).execute()).resolves.toEqual({
      outcome: 'unconfigured',
    });
    expect(page).not.toHaveBeenCalled();
  });

  it('records each tombstone with its erasure and stores the position of each page', async () => {
    const memory = deletionMemory();
    const { adapter, page } = source({
      first: { items: [{ organizationId: studioPivot, deletedAt }], nextCursor: 'c1' },
      c1: { items: [{ organizationId: atelierNord, deletedAt }], nextCursor: null },
    });

    await expect(recovery(memory, adapter).execute()).resolves.toEqual({
      outcome: 'recovered',
      pages: 2,
      recorded: 2,
      released: [],
    });
    expect(page.mock.calls).toEqual([[null], ['c1']]);
    expect(memory.states.get(studioPivot)).toMatchObject({ deletedAt, intakeStopped: true });
    expect(memory.states.get(atelierNord)).toMatchObject({ deletedAt });
    expect([...memory.erasures].sort()).toEqual([studioPivot, atelierNord].sort());
    expect(memory.position).toEqual({ cursor: 'c1', fullScanStartedAt: null, lastFullScanAt: now });
    expect(memory.transactions).toEqual(['system-read', 'system', 'system']);
  });

  it('reads the last page again from the stored cursor between full scans and records nothing twice', async () => {
    const memory = deletionMemory();
    memory.position = { cursor: 'c1', fullScanStartedAt: null, lastFullScanAt: hourAgo };
    const [, deleted] = OrganizationDeletion.initial(atelierNord).delete(6, deletedAt);
    memory.states.set(atelierNord, deleted.finishErasure(deletedAt).snapshot);
    const { adapter, page } = source({
      c1: { items: [{ organizationId: atelierNord, deletedAt }], nextCursor: null },
    });

    await expect(recovery(memory, adapter).execute()).resolves.toEqual({
      outcome: 'recovered',
      pages: 1,
      recorded: 0,
      released: [],
    });
    expect(page.mock.calls).toEqual([['c1']]);
    expect(memory.erasures.size).toBe(0);
    expect(memory.states.get(atelierNord)?.appliedSequence).toBe(6);
    expect(memory.position).toEqual({
      cursor: 'c1',
      fullScanStartedAt: null,
      lastFullScanAt: hourAgo,
    });
  });

  it('reads the export again from its first page once the last full scan is a day old', async () => {
    const memory = deletionMemory();
    memory.position = { cursor: 'c9', fullScanStartedAt: null, lastFullScanAt: twoDaysAgo };
    const { adapter, page } = source({
      first: { items: [], nextCursor: 'c1' },
      c1: { items: [], nextCursor: null },
    });

    await recovery(memory, adapter).execute();

    expect(page.mock.calls).toEqual([[null], ['c1']]);
    expect(memory.position).toEqual({ cursor: 'c1', fullScanStartedAt: null, lastFullScanAt: now });
  });

  it('enqueues the erasure again for a tombstone whose erasure is unfinished', async () => {
    const memory = deletionMemory();
    const [, deleted] = OrganizationDeletion.initial(atelierNord).delete(6, deletedAt);
    memory.states.set(atelierNord, deleted.snapshot);
    const { adapter } = source({
      first: { items: [{ organizationId: atelierNord, deletedAt }], nextCursor: null },
    });

    await recovery(memory, adapter).execute();

    expect([...memory.erasures]).toEqual([atelierNord]);
  });

  it('starts the intake again at the end of a full scan when its stop outlived its deletion by a day', async () => {
    const memory = deletionMemory();
    const [, expired] = OrganizationDeletion.initial(atelierNord).schedule(
      3,
      new Date('2026-11-30T09:00:00.000Z'),
    );
    const [, recent] = OrganizationDeletion.initial(studioPivot).schedule(
      1,
      new Date('2026-12-01T12:00:00.000Z'),
    );
    memory.states.set(atelierNord, expired.snapshot);
    memory.states.set(studioPivot, recent.snapshot);
    const { adapter } = source({ first: { items: [], nextCursor: null } });

    await expect(recovery(memory, adapter).execute()).resolves.toEqual({
      outcome: 'recovered',
      pages: 1,
      recorded: 0,
      released: [atelierNord],
    });
    expect(memory.states.get(atelierNord)).toMatchObject({
      appliedSequence: 3,
      intakeStopped: false,
      stopDeleteAt: null,
    });
    expect(memory.states.get(studioPivot)).toMatchObject({ intakeStopped: true });
  });

  it('dates the release from the start of a full scan begun in an earlier run', async () => {
    const memory = deletionMemory();
    const startedEarlier = new Date('2026-12-01T08:00:00.000Z');
    memory.position = { cursor: 'c1', fullScanStartedAt: startedEarlier, lastFullScanAt: null };
    const [, stopped] = OrganizationDeletion.initial(atelierNord).schedule(
      1,
      new Date('2026-11-30T09:00:00.000Z'),
    );
    memory.states.set(atelierNord, stopped.snapshot);
    const { adapter } = source({ c1: { items: [], nextCursor: null } });

    await expect(recovery(memory, adapter).execute()).resolves.toMatchObject({ released: [] });
    expect(memory.states.get(atelierNord)).toMatchObject({ intakeStopped: true });
    expect(memory.position).toEqual({
      cursor: 'c1',
      fullScanStartedAt: null,
      lastFullScanAt: startedEarlier,
    });
  });

  it('releases no stop outside a finished full scan, nor one the scan found deleted', async () => {
    const memory = deletionMemory();
    memory.position = { cursor: 'c1', fullScanStartedAt: null, lastFullScanAt: hourAgo };
    const [, expired] = OrganizationDeletion.initial(atelierNord).schedule(
      1,
      new Date('2026-11-01T09:00:00.000Z'),
    );
    memory.states.set(atelierNord, expired.snapshot);
    const incremental = source({ c1: { items: [], nextCursor: null } });

    await expect(recovery(memory, incremental.adapter).execute()).resolves.toMatchObject({
      released: [],
    });

    memory.position = { cursor: 'c1', fullScanStartedAt: null, lastFullScanAt: twoDaysAgo };
    const unfinished = source({ first: { items: [], nextCursor: 'c2' } });
    // The scan fails on its second page: it did not reach the end of the export.
    await expect(recovery(memory, unfinished.adapter).execute()).rejects.toThrow();
    expect(memory.states.get(atelierNord)).toMatchObject({ intakeStopped: true });

    memory.position = { cursor: null, fullScanStartedAt: null, lastFullScanAt: twoDaysAgo };
    const full = source({
      first: { items: [{ organizationId: atelierNord, deletedAt }], nextCursor: null },
    });
    await expect(recovery(memory, full.adapter).execute()).resolves.toMatchObject({
      recorded: 1,
      released: [],
    });
    expect(memory.states.get(atelierNord)).toMatchObject({ intakeStopped: true, deletedAt });
  });
});
