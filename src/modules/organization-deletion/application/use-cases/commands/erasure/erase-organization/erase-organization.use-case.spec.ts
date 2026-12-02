import { describe, expect, it, vi } from 'vitest';

import { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import type { OrganizationErasureBatch } from '../../../../models/erasure/organization-erasure-batch.model.js';
import type { OrganizationDataEraser } from '../../../../ports/outbound/persistence/erasure/organization-data-eraser.port.js';
import { atelierNord, deletionMemory } from '../../../organization-deletion.fixture.js';
import { EraseOrganization } from './erase-organization.use-case.js';

const deletedAt = new Date('2027-01-01T10:00:00.000Z');
const erasedAt = new Date('2027-01-01T10:03:00.000Z');

/** An eraser holding `left` batches of rows, which can fail at one call. */
function eraser(left: number, failAt?: number): OrganizationDataEraser & { calls: number } {
  const state = { calls: 0, left };
  return {
    get calls() {
      return state.calls;
    },
    eraseBatch: (): Promise<OrganizationErasureBatch> => {
      state.calls += 1;
      if (state.calls === failAt) return Promise.reject(new Error('Lock timeout.'));
      if (state.left === 0) return Promise.resolve({ outcome: 'none-left' });
      state.left -= 1;
      return Promise.resolve({ outcome: 'erased', table: 'tasks', rows: 500 });
    },
  };
}

function deletedMemory() {
  const memory = deletionMemory();
  const [, deleted] = OrganizationDeletion.initial(atelierNord).delete(4, deletedAt);
  memory.states.set(atelierNord, deleted.snapshot);
  return memory;
}

describe('EraseOrganization', () => {
  it('erases nothing for an organization without a tombstone', async () => {
    const memory = deletionMemory();
    const batches = eraser(3);

    await expect(
      new EraseOrganization(memory.work, batches, () => erasedAt).execute({
        organizationId: atelierNord,
      }),
    ).resolves.toEqual({ outcome: 'not-deleted' });
    expect(batches.calls).toBe(0);
  });

  it('erases batch after batch until none is left, then records the end on the tombstone', async () => {
    const memory = deletedMemory();

    await expect(
      new EraseOrganization(memory.work, eraser(3), () => erasedAt).execute({
        organizationId: atelierNord,
      }),
    ).resolves.toEqual({ outcome: 'erased', batches: 3, rows: 1_500 });
    expect(memory.states.get(atelierNord)).toMatchObject({ deletedAt, erasedAt });
  });

  it('resumes from what is left after a failed batch, keeping the batches committed before it', async () => {
    const memory = deletedMemory();
    const batches = eraser(3, 2);
    const erase = new EraseOrganization(memory.work, batches, () => erasedAt);

    await expect(erase.execute({ organizationId: atelierNord })).rejects.toThrow('Lock timeout.');
    expect(memory.states.get(atelierNord)?.erasedAt).toBeNull();
    await expect(erase.execute({ organizationId: atelierNord })).resolves.toEqual({
      outcome: 'erased',
      batches: 2,
      rows: 1_000,
    });
    await expect(erase.execute({ organizationId: atelierNord })).resolves.toEqual({
      outcome: 'erased',
      batches: 0,
      rows: 0,
    });
    expect(memory.states.get(atelierNord)?.erasedAt).toEqual(erasedAt);
  });

  it('starts no batch once its signal aborted', async () => {
    const memory = deletedMemory();
    const batches = eraser(3);
    const controller = new AbortController();
    controller.abort(new Error('Expired.'));
    const now = vi.fn(() => erasedAt);

    await expect(
      new EraseOrganization(memory.work, batches, now).execute({
        organizationId: atelierNord,
        signal: controller.signal,
      }),
    ).rejects.toThrow('Expired.');
    expect(batches.calls).toBe(0);
    expect(now).not.toHaveBeenCalled();
  });
});
