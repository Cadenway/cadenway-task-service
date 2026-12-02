import { describe, expect, it, vi } from 'vitest';

import { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import type { OrganizationDeletionSnapshot } from '../../../../../domain/value-objects/deletion/organization-deletion-snapshot.value-object.js';
import type { DeletedOrganizationPage } from '../../../../models/recovery/deleted-organization-page.model.js';
import type { DeletionRecoveryPosition } from '../../../../models/recovery/deletion-recovery-position.model.js';
import type { OrganizationDeletionStates } from '../../../../models/recovery/organization-deletion-states.model.js';
import type { PendingOrganizationDeletionPage } from '../../../../models/recovery/pending-organization-deletion-page.model.js';
import type { DeletedOrganizationsSource } from '../../../../ports/outbound/organizations/recovery/deleted-organizations-source.port.js';
import type { OrganizationDeletionStatesSource } from '../../../../ports/outbound/organizations/recovery/organization-deletion-states-source.port.js';
import { atelierNord, deletionMemory } from '../../../organization-deletion.fixture.js';
import type { DeletionMemory } from '../../../organization-deletion.fixture.js';
import { RecoverDeletedOrganizations } from './recover-deleted-organizations.use-case.js';

const studioPivot = '019a5f40-2b6d-7e1a-8c3f-5d7e9a1b3c50';
const deletedAt = new Date('2026-11-20T03:00:00.000Z');
const now = new Date('2026-12-02T10:00:00.000Z');
const hourAgo = new Date('2026-12-02T09:00:00.000Z');
const twoDaysAgo = new Date('2026-11-30T10:00:00.000Z');
const deleteAt = new Date('2027-01-01T10:00:00.000Z');
const laterDeleteAt = new Date('2027-02-01T10:00:00.000Z');

/** A stored position, between full scans unless stated. */
function at(position: Partial<DeletionRecoveryPosition>): DeletionRecoveryPosition {
  return {
    cursor: null,
    fullScanStartedAt: null,
    lastFullScanAt: null,
    reconciliationPhase: null,
    reconciliationCursor: null,
    ...position,
  };
}

/** The fake reads of organization-service, by cursor (`first` for the first page). */
function setup(
  tombstonePages: Readonly<Record<string, DeletedOrganizationPage>> = {
    first: { items: [], nextCursor: null },
  },
) {
  const memory: DeletionMemory = deletionMemory();
  const page = vi.fn((cursor: string | null): Promise<DeletedOrganizationPage> => {
    const found = tombstonePages[cursor ?? 'first'];
    if (found === undefined) return Promise.reject(new Error(`No page ${String(cursor)}.`));
    return Promise.resolve(found);
  });
  let configured = true;
  const tombstones: DeletedOrganizationsSource = { isConfigured: () => configured, page };
  const pendingPage = vi
    .fn<(cursor: string | null) => Promise<PendingOrganizationDeletionPage>>()
    .mockResolvedValue({ items: [], nextCursor: null });
  const lookup = vi
    .fn<(ids: readonly string[]) => Promise<OrganizationDeletionStates>>()
    .mockImplementation((ids) => Promise.resolve({ items: [], unknown: [...ids] }));
  const states: OrganizationDeletionStatesSource = { pendingPage, lookup };
  return {
    memory,
    page,
    pendingPage,
    lookup,
    unconfigure: (): void => {
      configured = false;
    },
    recover: new RecoverDeletedOrganizations(memory.work, tombstones, states, () => now),
  };
}

/** Stores a stop of the organization by a scheduling. */
function stop(memory: DeletionMemory, id: string, sequence: number, legacy = false): void {
  const [, state] = OrganizationDeletion.initial(id).schedule(sequence, deleteAt);
  memory.states.set(id, legacy ? { ...state.snapshot, stopDeleteAt: null } : state.snapshot);
}

/** The stored state of the organization. */
function stored(memory: DeletionMemory, id: string): OrganizationDeletionSnapshot {
  const snapshot = memory.states.get(id);
  if (snapshot === undefined) throw new Error('Missing test state.');
  return snapshot;
}

describe('RecoverDeletedOrganizations', () => {
  describe('the tombstones', () => {
    it('reads nothing without the origin or the signing key of organization-service', async () => {
      const f = setup();
      f.unconfigure();

      await expect(f.recover.execute()).resolves.toEqual({ outcome: 'unconfigured' });
      expect(f.page).not.toHaveBeenCalled();
      expect(f.pendingPage).not.toHaveBeenCalled();
    });

    it('records each tombstone with its erasure and stores the position of each page', async () => {
      const f = setup({
        first: { items: [{ organizationId: studioPivot, deletedAt }], nextCursor: 'c1' },
        c1: { items: [{ organizationId: atelierNord, deletedAt }], nextCursor: null },
      });

      await expect(f.recover.execute()).resolves.toEqual({
        outcome: 'recovered',
        pages: 3,
        recorded: 2,
        released: [],
        unknown: [],
        reconciliationUnavailable: false,
      });
      expect(f.page.mock.calls).toEqual([[null], ['c1']]);
      expect(f.memory.states.get(studioPivot)).toMatchObject({ deletedAt, intakeStopped: true });
      expect(f.memory.states.get(atelierNord)).toMatchObject({ deletedAt });
      expect([...f.memory.erasures].sort()).toEqual([studioPivot, atelierNord].sort());
      expect(f.memory.position).toEqual(at({ cursor: 'c1', lastFullScanAt: now }));
    });

    it('reads the last page again from the stored cursor between full scans and records nothing twice', async () => {
      const f = setup({
        c1: { items: [{ organizationId: atelierNord, deletedAt }], nextCursor: null },
      });
      f.memory.position = at({ cursor: 'c1', lastFullScanAt: hourAgo });
      const [, deleted] = OrganizationDeletion.initial(atelierNord).delete(6, deletedAt);
      f.memory.states.set(atelierNord, deleted.finishErasure(deletedAt).snapshot);
      stop(f.memory, studioPivot, 1);

      await expect(f.recover.execute()).resolves.toMatchObject({ pages: 1, recorded: 0 });
      expect(f.page.mock.calls).toEqual([['c1']]);
      expect(f.memory.erasures.size).toBe(0);
      expect(f.memory.position).toEqual(at({ cursor: 'c1', lastFullScanAt: hourAgo }));
      // Between full scans the stops are not reconciled.
      expect(f.pendingPage).not.toHaveBeenCalled();
      expect(f.lookup).not.toHaveBeenCalled();
    });

    it('reads the export again from its first page once the last full scan is a day old', async () => {
      const f = setup({
        first: { items: [], nextCursor: 'c1' },
        c1: { items: [], nextCursor: null },
      });
      f.memory.position = at({ cursor: 'c9', lastFullScanAt: twoDaysAgo });

      await f.recover.execute();

      expect(f.page.mock.calls).toEqual([[null], ['c1']]);
      expect(f.memory.position).toEqual(at({ cursor: 'c1', lastFullScanAt: now }));
    });

    it('enqueues the erasure again for a tombstone whose erasure is unfinished', async () => {
      const f = setup({
        first: { items: [{ organizationId: atelierNord, deletedAt }], nextCursor: null },
      });
      const [, deleted] = OrganizationDeletion.initial(atelierNord).delete(6, deletedAt);
      f.memory.states.set(atelierNord, deleted.snapshot);

      await f.recover.execute();

      expect([...f.memory.erasures]).toEqual([atelierNord]);
    });

    it('records a tombstone over the terminal fence and never looks its organization up', async () => {
      const f = setup({
        first: { items: [{ organizationId: atelierNord, deletedAt }], nextCursor: null },
      });
      stop(f.memory, atelierNord, 3);
      const fenced = OrganizationDeletion.restore(stored(f.memory, atelierNord)).reconcile({
        status: 'deleted',
        deletionSequence: null,
      });
      f.memory.states.set(atelierNord, fenced.snapshot);

      await expect(f.recover.execute()).resolves.toMatchObject({ recorded: 1 });
      expect(stored(f.memory, atelierNord)).toMatchObject({ deletedAt, intakeStopped: true });
      expect(f.memory.erasures.has(atelierNord)).toBe(true);
      expect(f.lookup).not.toHaveBeenCalled();
    });

    it('fails the run on a tombstone page that fails, before any reconciliation', async () => {
      const f = setup({ first: { items: [], nextCursor: 'c2' } });
      stop(f.memory, atelierNord, 1);

      await expect(f.recover.execute()).rejects.toThrow();
      expect(f.pendingPage).not.toHaveBeenCalled();
      expect(stored(f.memory, atelierNord).intakeStopped).toBe(true);
    });
  });

  describe('step 1, the pending-deletion export', () => {
    it('applies each newer listed scheduling, so a late older cancellation is stale', async () => {
      const f = setup();
      stop(f.memory, studioPivot, 2);
      f.pendingPage.mockResolvedValue({
        items: [
          { organizationId: atelierNord, deletionSequence: 4, deleteAt },
          { organizationId: studioPivot, deletionSequence: 5, deleteAt: laterDeleteAt },
        ],
        nextCursor: null,
      });

      await f.recover.execute();

      expect(stored(f.memory, atelierNord)).toMatchObject({
        appliedSequence: 4,
        intakeStopped: true,
        stopDeleteAt: deleteAt,
      });
      expect(stored(f.memory, studioPivot)).toMatchObject({
        appliedSequence: 5,
        stopDeleteAt: laterDeleteAt,
      });
      expect(OrganizationDeletion.restore(stored(f.memory, atelierNord)).cancel(3)[0]).toBe(
        'stale',
      );
      // Listed: neither is looked up.
      expect(f.lookup).not.toHaveBeenCalled();
    });

    it('never rolls a newer event back on an older listed scheduling', async () => {
      const f = setup();
      const [, cancelled] = OrganizationDeletion.initial(atelierNord).cancel(5);
      f.memory.states.set(atelierNord, cancelled.snapshot);
      f.pendingPage.mockResolvedValue({
        items: [{ organizationId: atelierNord, deletionSequence: 4, deleteAt }],
        nextCursor: null,
      });

      await f.recover.execute();

      expect(stored(f.memory, atelierNord)).toMatchObject({
        appliedSequence: 5,
        intakeStopped: false,
      });
    });

    it('pages the export to its end across runs before any lookup', async () => {
      const f = setup();
      stop(f.memory, atelierNord, 3);
      f.pendingPage.mockImplementation((cursor) =>
        Promise.resolve({
          items: [],
          nextCursor: cursor === null ? '1' : String(Number(cursor) + 1),
        }),
      );

      await f.recover.execute();

      // One tombstone page and 19 pending pages: the budget of the run.
      expect(f.pendingPage).toHaveBeenCalledTimes(19);
      expect(f.lookup).not.toHaveBeenCalled();
      expect(f.memory.position).toMatchObject({
        fullScanStartedAt: now,
        reconciliationPhase: 'pending',
        reconciliationCursor: '19',
      });

      f.pendingPage.mockResolvedValue({ items: [], nextCursor: null });
      await f.recover.execute();

      expect(f.pendingPage.mock.calls[19]).toEqual(['19']);
      expect(f.lookup).toHaveBeenCalledOnce();
      expect(f.memory.position).toMatchObject({ fullScanStartedAt: null, lastFullScanAt: now });
    });

    it('keeps every stop and the position when a page fails, and resumes on the next run', async () => {
      const f = setup();
      stop(f.memory, atelierNord, 3);
      f.pendingPage
        .mockResolvedValueOnce({ items: [], nextCursor: 'p2' })
        .mockRejectedValueOnce(new Error('unavailable'));

      await expect(f.recover.execute()).resolves.toMatchObject({
        reconciliationUnavailable: true,
        released: [],
      });
      expect(f.lookup).not.toHaveBeenCalled();
      expect(f.memory.position).toMatchObject({
        reconciliationPhase: 'pending',
        reconciliationCursor: 'p2',
      });
      expect(stored(f.memory, atelierNord).intakeStopped).toBe(true);

      await f.recover.execute();

      expect(f.pendingPage.mock.calls.at(-1)).toEqual(['p2']);
      expect(f.lookup).toHaveBeenCalledOnce();
    });
  });

  describe('step 2, the lookup of the unlisted stops', () => {
    it.each([3, 5])(
      'releases the stop on an active answer at sequence %i and records it as the cancellation',
      async (sequence) => {
        const f = setup();
        stop(f.memory, atelierNord, 3);
        f.lookup.mockResolvedValue({
          items: [{ organizationId: atelierNord, status: 'active', deletionSequence: sequence }],
          unknown: [],
        });

        await expect(f.recover.execute()).resolves.toMatchObject({ released: [atelierNord] });
        expect(stored(f.memory, atelierNord)).toMatchObject({
          intakeStopped: false,
          appliedSequence: sequence,
          stopDeleteAt: null,
        });
      },
    );

    it('reconciles a stop recorded without its deleteAt like any other', async () => {
      const f = setup();
      stop(f.memory, atelierNord, 3, true);
      f.lookup.mockResolvedValue({
        items: [{ organizationId: atelierNord, status: 'active', deletionSequence: 4 }],
        unknown: [],
      });

      await expect(f.recover.execute()).resolves.toMatchObject({ released: [atelierNord] });
      expect(f.lookup.mock.calls).toEqual([[[atelierNord]]]);
    });

    it('keeps the stop on an active answer older than the applied sequence', async () => {
      const f = setup();
      stop(f.memory, atelierNord, 3);
      f.lookup.mockResolvedValue({
        items: [{ organizationId: atelierNord, status: 'active', deletionSequence: 2 }],
        unknown: [],
      });

      await expect(f.recover.execute()).resolves.toMatchObject({ released: [] });
      expect(stored(f.memory, atelierNord)).toMatchObject({
        intakeStopped: true,
        appliedSequence: 3,
      });
    });

    it.each([2, 3, 4])(
      'applies a pending-deletion answer at sequence %i only when it is greater',
      async (sequence) => {
        const f = setup();
        stop(f.memory, atelierNord, 3);
        f.lookup.mockResolvedValue({
          items: [
            {
              organizationId: atelierNord,
              status: 'pending-deletion',
              deletionSequence: sequence,
              deleteAt: laterDeleteAt,
            },
          ],
          unknown: [],
        });

        await f.recover.execute();

        expect(stored(f.memory, atelierNord)).toMatchObject({
          intakeStopped: true,
          appliedSequence: Math.max(3, sequence),
          stopDeleteAt: sequence > 3 ? laterDeleteAt : deleteAt,
        });
      },
    );

    it.each([null, 4])(
      'keeps the stop on a deleted answer and records the terminal fence with sequence %s',
      async (sequence) => {
        const f = setup();
        stop(f.memory, atelierNord, 3);
        f.lookup.mockResolvedValue({
          items: [{ organizationId: atelierNord, status: 'deleted', deletionSequence: sequence }],
          unknown: [],
        });

        await f.recover.execute();

        expect(stored(f.memory, atelierNord)).toMatchObject({
          intakeStopped: true,
          finalDeletionObserved: true,
          finalSequence: sequence,
          deletedAt: null,
        });
        // No tombstone, so no erasure, until the event or the export brings it.
        expect(f.memory.erasures.size).toBe(0);
      },
    );

    it('keeps the stop and reports an unknown organization', async () => {
      const f = setup();
      stop(f.memory, atelierNord, 3);

      await expect(f.recover.execute()).resolves.toMatchObject({
        unknown: [atelierNord],
        released: [],
      });
      expect(stored(f.memory, atelierNord)).toMatchObject({
        intakeStopped: true,
        appliedSequence: 3,
      });
      expect(f.memory.position).toMatchObject({ fullScanStartedAt: null, lastFullScanAt: now });
    });

    it('keeps every stop and the position when the lookup fails, and retries on the next run', async () => {
      const f = setup();
      stop(f.memory, atelierNord, 3);
      f.lookup.mockRejectedValueOnce(new Error('unavailable'));

      await expect(f.recover.execute()).resolves.toMatchObject({
        reconciliationUnavailable: true,
      });
      expect(stored(f.memory, atelierNord).intakeStopped).toBe(true);
      expect(f.memory.position).toMatchObject({
        fullScanStartedAt: now,
        reconciliationPhase: 'lookup',
        reconciliationCursor: null,
      });

      f.lookup.mockResolvedValueOnce({
        items: [{ organizationId: atelierNord, status: 'active', deletionSequence: 4 }],
        unknown: [],
      });
      await expect(f.recover.execute()).resolves.toMatchObject({ released: [atelierNord] });
      // The next run read the tombstones first, then the lookup again.
      expect(f.page).toHaveBeenCalledTimes(2);
      expect(f.pendingPage).toHaveBeenCalledOnce();
    });

    it('finishes a full scan that spans more than a day from its checkpoint, then starts the next one', async () => {
      const f = setup({
        first: { items: [], nextCursor: null },
        c1: { items: [], nextCursor: null },
      });
      stop(f.memory, atelierNord, 3);
      stop(f.memory, studioPivot, 3);
      f.memory.pendingMarks.set(studioPivot, twoDaysAgo.getTime());
      f.memory.position = at({
        cursor: 'c1',
        fullScanStartedAt: twoDaysAgo,
        lastFullScanAt: new Date('2026-11-29T10:00:00.000Z'),
        reconciliationPhase: 'pending',
        reconciliationCursor: 'p5',
      });

      // The scan begun two days ago resumes from its checkpoints and completes.
      await f.recover.execute();

      expect(f.page.mock.calls).toEqual([['c1']]);
      expect(f.pendingPage.mock.calls).toEqual([['p5']]);
      // Listed by the old scan, so only the other stop is looked up.
      expect(f.lookup.mock.calls).toEqual([[[atelierNord]]]);
      expect(f.memory.position).toEqual(
        at({ cursor: 'c1', fullScanStartedAt: null, lastFullScanAt: twoDaysAgo }),
      );

      // It started more than a day ago: the next full scan starts at once, from the first page.
      await f.recover.execute();

      expect(f.page.mock.calls.slice(1)).toEqual([[null]]);
      expect(f.pendingPage.mock.calls.slice(1)).toEqual([[null]]);
      expect(f.lookup.mock.calls.slice(1)).toEqual([[[atelierNord, studioPivot].sort()]]);
      expect(f.memory.position).toEqual(at({ cursor: null, lastFullScanAt: now }));
    });

    it('decides against the sequence applied when the answer arrives, so a newer event wins', async () => {
      const f = setup();
      stop(f.memory, atelierNord, 3);
      f.lookup.mockImplementation(() => {
        const current = OrganizationDeletion.restore(stored(f.memory, atelierNord));
        f.memory.states.set(atelierNord, current.schedule(6, laterDeleteAt)[1].snapshot);
        return Promise.resolve({
          items: [{ organizationId: atelierNord, status: 'active', deletionSequence: 5 }],
          unknown: [],
        });
      });

      await expect(f.recover.execute()).resolves.toMatchObject({ released: [] });
      expect(stored(f.memory, atelierNord)).toMatchObject({
        intakeStopped: true,
        appliedSequence: 6,
        stopDeleteAt: laterDeleteAt,
      });
    });

    it('applies each answer in its own transaction', async () => {
      const f = setup();
      stop(f.memory, atelierNord, 3);
      stop(f.memory, studioPivot, 3);
      f.lookup.mockResolvedValue({
        items: [
          { organizationId: atelierNord, status: 'active', deletionSequence: 4 },
          { organizationId: studioPivot, status: 'active', deletionSequence: 4 },
        ],
        unknown: [],
      });

      await f.recover.execute();

      const locks = f.memory.locks.filter((lock) => lock.startsWith('exclusive:'));
      expect(locks).toEqual([`exclusive:${atelierNord}`, `exclusive:${studioPivot}`]);
      // Read, tombstone page, pending page, candidates, two answers, cursor, candidates, end.
      expect(f.memory.transactions).toEqual([
        'system-read',
        'system',
        'system',
        'system-read',
        'system',
        'system',
        'system',
        'system-read',
        'system',
      ]);
    });

    it('looks the unlisted stops up 100 at a time and none that the export listed', async () => {
      const f = setup();
      const ids: string[] = [];
      for (let index = 1; index <= 101; index += 1) {
        const id = `019a5f3c-8d2e-7c4a-9b1f-${String(index).padStart(12, '0')}`;
        ids.push(id);
        stop(f.memory, id, 3);
      }
      f.pendingPage.mockResolvedValue({
        items: [{ organizationId: atelierNord, deletionSequence: 1, deleteAt }],
        nextCursor: null,
      });
      stop(f.memory, atelierNord, 1);

      await f.recover.execute();

      expect(f.lookup.mock.calls.map(([batch]) => batch)).toEqual([
        ids.slice(0, 100),
        ids.slice(100),
      ]);
    });

    it('writes neither a newer state nor a marker nor a position over an overlapping run', async () => {
      const f = setup();
      stop(f.memory, atelierNord, 3);
      const newer: DeletionRecoveryPosition = at({
        cursor: 'other',
        fullScanStartedAt: hourAgo,
        reconciliationPhase: 'pending',
        reconciliationCursor: 'p7',
      });
      f.pendingPage.mockImplementation(() => {
        f.memory.position = newer;
        f.memory.pendingMarks.set(studioPivot, hourAgo.getTime());
        return Promise.resolve({
          items: [{ organizationId: atelierNord, deletionSequence: 5, deleteAt: laterDeleteAt }],
          nextCursor: null,
        });
      });

      await expect(f.recover.execute()).rejects.toThrow('concurrent run');
      expect(f.memory.position).toEqual(newer);
      expect([...f.memory.pendingMarks]).toEqual([[studioPivot, hourAgo.getTime()]]);
      expect(stored(f.memory, atelierNord)).toMatchObject({ appliedSequence: 3 });
    });

    it('marks the listed organizations with the generation of the scan that listed them', async () => {
      const f = setup();
      stop(f.memory, atelierNord, 3);
      f.memory.pendingMarks.set(atelierNord, twoDaysAgo.getTime());
      f.pendingPage.mockResolvedValue({
        items: [{ organizationId: atelierNord, deletionSequence: 3, deleteAt }],
        nextCursor: null,
      });

      await f.recover.execute();

      expect(f.memory.pendingMarks.get(atelierNord)).toBe(now.getTime());
      // Listed in this generation, so not looked up despite a mark of an older one.
      expect(f.lookup).not.toHaveBeenCalled();
    });
  });
});
