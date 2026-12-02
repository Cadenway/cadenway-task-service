import { describe, expect, it } from 'vitest';

import { OrganizationDeletionError } from '../../errors/deletion/organization-deletion.error.js';
import { OrganizationDeletion } from './organization-deletion.aggregate.js';

const atelierNord = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const deletedAt = new Date('2027-01-01T10:00:00.000Z');
const deleteAt = new Date('2027-01-31T10:00:00.000Z');

describe('OrganizationDeletion', () => {
  it('stops the intake at a scheduling and starts it again at its cancellation', () => {
    const [scheduled, stopped] = OrganizationDeletion.initial(atelierNord).schedule(1, deleteAt);
    const [cancelled, started] = stopped.cancel(2);

    expect(scheduled).toBe('applied');
    expect(stopped.snapshot).toMatchObject({ appliedSequence: 1, intakeStopped: true });
    expect(cancelled).toBe('applied');
    expect(started.snapshot).toMatchObject({ appliedSequence: 2, intakeStopped: false });
  });

  it('ignores a scheduling that arrives after its own cancellation', () => {
    const [, cancelled] = OrganizationDeletion.initial(atelierNord).cancel(2);
    const [outcome, state] = cancelled.schedule(1, deleteAt);

    expect(outcome).toBe('stale');
    expect(state.snapshot).toMatchObject({ appliedSequence: 2, intakeStopped: false });
  });

  it('ignores the cancellation of an older deletion after the scheduling of a newer one', () => {
    const [, scheduled] = OrganizationDeletion.initial(atelierNord).schedule(3, deleteAt);
    const [outcome, state] = scheduled.cancel(2);

    expect(outcome).toBe('stale');
    expect(state.snapshot.intakeStopped).toBe(true);
  });

  it('applies the final deletion whatever the sequence applied and drops every later event', () => {
    const [, scheduled] = OrganizationDeletion.initial(atelierNord).schedule(7, deleteAt);
    const [outcome, deleted] = scheduled.delete(4, deletedAt);

    expect(outcome).toBe('applied');
    expect(deleted.snapshot).toMatchObject({
      appliedSequence: 7,
      intakeStopped: true,
      deletedAt,
      erasedAt: null,
    });
    expect(deleted.awaitsErasure()).toBe(true);
    expect(deleted.cancel(9)).toEqual(['dropped', deleted]);
    expect(deleted.schedule(10, deleteAt)).toEqual(['dropped', deleted]);
    expect(deleted.delete(11, new Date())).toEqual(['dropped', deleted]);
  });

  it('records a tombstone of the export, which carries no sequence', () => {
    const [outcome, deleted] = OrganizationDeletion.initial(atelierNord).delete(null, deletedAt);

    expect(outcome).toBe('applied');
    expect(deleted.snapshot).toMatchObject({ appliedSequence: 0, intakeStopped: true, deletedAt });
  });

  it('drops every scheduling and cancellation after the terminal fence but still records the final deletion', () => {
    const [, stopped] = OrganizationDeletion.initial(atelierNord).schedule(1, deleteAt);
    for (const sequence of [null, 2]) {
      const fenced = stopped.reconcile({ status: 'deleted', deletionSequence: sequence });
      expect(fenced.snapshot).toMatchObject({
        intakeStopped: true,
        stopDeleteAt: deleteAt,
        finalDeletionObserved: true,
        finalSequence: sequence,
        deletedAt: null,
      });
      expect(fenced.cancel(99)).toEqual(['dropped', fenced]);
      expect(fenced.schedule(100, deleteAt)).toEqual(['dropped', fenced]);
      const [outcome, deleted] = fenced.delete(2, deletedAt);
      expect(outcome).toBe('applied');
      expect(deleted.snapshot).toMatchObject({ finalSequence: 2, deletedAt, stopDeleteAt: null });
      expect(deleted.awaitsErasure()).toBe(true);
      const [exported, tombstone] = fenced.delete(null, deletedAt);
      expect(exported).toBe('applied');
      expect(tombstone.snapshot).toMatchObject({ finalSequence: sequence, deletedAt });
    }
  });
  it('finishes the erasure once, and only of a deleted organization', () => {
    const [, deleted] = OrganizationDeletion.initial(atelierNord).delete(2, deletedAt);
    const erasedAt = new Date('2027-01-01T10:05:00.000Z');
    const erased = deleted.finishErasure(erasedAt);

    expect(erased.snapshot.erasedAt).toEqual(erasedAt);
    expect(erased.awaitsErasure()).toBe(false);
    expect(erased.finishErasure(new Date())).toBe(erased);
    expect(() => OrganizationDeletion.initial(atelierNord).finishErasure(erasedAt)).toThrow(
      OrganizationDeletionError,
    );
  });

  it('refuses a sequence below one and a stored state that breaks an invariant', () => {
    expect(() => OrganizationDeletion.initial(atelierNord).schedule(0, deleteAt)).toThrow(
      OrganizationDeletionError,
    );
    expect(() => OrganizationDeletion.initial(atelierNord).cancel(1.5)).toThrow(
      OrganizationDeletionError,
    );
    expect(() =>
      OrganizationDeletion.restore({
        organizationId: atelierNord,
        appliedSequence: 3,
        intakeStopped: false,
        stopDeleteAt: null,
        finalDeletionObserved: false,
        finalSequence: null,
        deletedAt,
        erasedAt: null,
      }),
    ).toThrow(OrganizationDeletionError);
    expect(() =>
      OrganizationDeletion.restore({
        organizationId: atelierNord,
        appliedSequence: 3,
        intakeStopped: true,
        stopDeleteAt: null,
        finalDeletionObserved: false,
        finalSequence: null,
        deletedAt: null,
        erasedAt: deletedAt,
      }),
    ).toThrow(OrganizationDeletionError);
  });

  it('releases a stop only on an active lookup at or above the applied sequence', () => {
    const [, stopped] = OrganizationDeletion.initial(atelierNord).schedule(4, deleteAt);

    expect(stopped.reconcile({ status: 'active', deletionSequence: 3 })).toBe(stopped);
    expect(stopped.reconcile({ status: 'active', deletionSequence: 4 }).snapshot).toMatchObject({
      appliedSequence: 4,
      intakeStopped: false,
      stopDeleteAt: null,
    });
    const released = stopped.reconcile({ status: 'active', deletionSequence: 5 });
    expect(released.snapshot).toMatchObject({ appliedSequence: 5, intakeStopped: false });
    // The released sequence is recorded as the cancellation: its late event is stale.
    expect(released.cancel(5)[0]).toBe('stale');
    expect(released.schedule(4, deleteAt)[0]).toBe('stale');
  });

  it('applies a pending-deletion lookup only when its sequence is greater', () => {
    const [, stopped] = OrganizationDeletion.initial(atelierNord).schedule(4, deleteAt);
    const later = new Date('2027-03-01T10:00:00.000Z');

    expect(
      stopped.reconcile({ status: 'pending-deletion', deletionSequence: 4, deleteAt: later }),
    ).toBe(stopped);
    expect(
      stopped.reconcile({ status: 'pending-deletion', deletionSequence: 3, deleteAt: later }),
    ).toBe(stopped);
    const rescheduled = stopped.reconcile({
      status: 'pending-deletion',
      deletionSequence: 6,
      deleteAt: later,
    });
    expect(rescheduled.snapshot).toMatchObject({
      appliedSequence: 6,
      intakeStopped: true,
      stopDeleteAt: later,
    });
    expect(rescheduled.cancel(5)[0]).toBe('stale');
  });

  it('changes nothing on a lookup once the tombstone or the fence is recorded', () => {
    const [, stopped] = OrganizationDeletion.initial(atelierNord).schedule(1, deleteAt);
    const fenced = stopped.reconcile({ status: 'deleted', deletionSequence: 3 });
    const [, deleted] = stopped.delete(2, deletedAt);

    for (const state of [fenced, deleted]) {
      expect(state.reconcile({ status: 'active', deletionSequence: 9 })).toBe(state);
      expect(state.reconcile({ status: 'pending-deletion', deletionSequence: 9, deleteAt })).toBe(
        state,
      );
      expect(state.reconcile({ status: 'deleted', deletionSequence: 9 })).toBe(state);
    }
  });

  it('starts no intake that is not stopped on an active lookup', () => {
    const [, cancelled] = OrganizationDeletion.initial(atelierNord).cancel(2);

    expect(cancelled.reconcile({ status: 'active', deletionSequence: 7 })).toBe(cancelled);
  });

  it('refuses an invalid lookup sequence', () => {
    const [, stopped] = OrganizationDeletion.initial(atelierNord).schedule(1, deleteAt);

    expect(() => stopped.reconcile({ status: 'active', deletionSequence: -1 })).toThrow(
      OrganizationDeletionError,
    );
    expect(() => stopped.reconcile({ status: 'deleted', deletionSequence: 0 })).toThrow(
      OrganizationDeletionError,
    );
  });

  it('keeps no stop once cancelled or deleted, nor on a stored state that breaks it', () => {
    const [, stopped] = OrganizationDeletion.initial(atelierNord).schedule(1, deleteAt);
    const [, cancelled] = stopped.cancel(2);
    const [, deleted] = stopped.delete(2, deletedAt);

    expect(cancelled.snapshot).toMatchObject({ intakeStopped: false, stopDeleteAt: null });
    expect(deleted.snapshot.stopDeleteAt).toBeNull();
    expect(() =>
      OrganizationDeletion.restore({ ...cancelled.snapshot, stopDeleteAt: deleteAt }),
    ).toThrow(OrganizationDeletionError);
    expect(() =>
      OrganizationDeletion.restore({ ...deleted.snapshot, stopDeleteAt: deleteAt }),
    ).toThrow(OrganizationDeletionError);
    expect(() => OrganizationDeletion.restore({ ...stopped.snapshot, finalSequence: 3 })).toThrow(
      OrganizationDeletionError,
    );
    // A stop recorded before its deleteAt was kept is reconciled like any other.
    const legacy = OrganizationDeletion.restore({ ...stopped.snapshot, stopDeleteAt: null });
    expect(legacy.reconcile({ status: 'active', deletionSequence: 1 }).snapshot.intakeStopped).toBe(
      false,
    );
  });
});
