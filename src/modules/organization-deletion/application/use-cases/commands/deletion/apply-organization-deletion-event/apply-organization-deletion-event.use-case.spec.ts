import { describe, expect, it } from 'vitest';

import { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import { atelierNord, deletionMemory } from '../../../organization-deletion.fixture.js';
import type { ApplyOrganizationDeletionEventInput } from './apply-organization-deletion-event.input.js';
import { ApplyOrganizationDeletionEvent } from './apply-organization-deletion-event.use-case.js';

const occurredAt = new Date('2027-01-01T10:00:00.000Z');
const deleteAt = new Date('2027-01-31T10:00:00.000Z');

function event(
  kind: ApplyOrganizationDeletionEventInput['kind'],
  deletionSequence: number,
): ApplyOrganizationDeletionEventInput {
  return {
    kind,
    organizationId: atelierNord,
    deletionSequence,
    occurredAt,
    deleteAt: kind === 'scheduled' ? deleteAt : null,
  };
}

describe('ApplyOrganizationDeletionEvent', () => {
  it('stops the intake at the scheduling and starts it again at the cancellation, in the tenant transaction', async () => {
    const memory = deletionMemory();
    const apply = new ApplyOrganizationDeletionEvent(memory.work);

    await expect(apply.execute(event('scheduled', 1))).resolves.toEqual({
      outcome: 'applied',
      erasureEnqueued: false,
    });
    expect(memory.states.get(atelierNord)).toMatchObject({
      intakeStopped: true,
      stopDeleteAt: deleteAt,
    });
    await apply.execute(event('cancelled', 2));

    expect(memory.states.get(atelierNord)).toMatchObject({
      appliedSequence: 2,
      intakeStopped: false,
      stopDeleteAt: null,
    });
    expect(memory.transactions).toEqual(['tenant', 'tenant']);
    expect(memory.locks).toEqual([`exclusive:${atelierNord}`, `exclusive:${atelierNord}`]);
  });

  it('keeps the intake open when the scheduling arrives after its own cancellation', async () => {
    const memory = deletionMemory();
    const apply = new ApplyOrganizationDeletionEvent(memory.work);

    await apply.execute(event('cancelled', 2));
    const late = await apply.execute(event('scheduled', 1));

    expect(late.outcome).toBe('stale');
    expect(memory.states.get(atelierNord)).toMatchObject({
      appliedSequence: 2,
      intakeStopped: false,
    });
  });

  it('drops a scheduling or a cancellation after the terminal fence, but applies the final deletion', async () => {
    const memory = deletionMemory();
    const apply = new ApplyOrganizationDeletionEvent(memory.work);
    await apply.execute(event('scheduled', 1));
    const stopped = memory.states.get(atelierNord);
    if (stopped === undefined) throw new Error('Missing test state.');
    memory.states.set(
      atelierNord,
      OrganizationDeletion.restore(stopped).reconcile({ status: 'deleted', deletionSequence: null })
        .snapshot,
    );

    await expect(apply.execute(event('cancelled', 9))).resolves.toEqual({
      outcome: 'dropped',
      erasureEnqueued: false,
    });
    await expect(apply.execute(event('scheduled', 10))).resolves.toMatchObject({
      outcome: 'dropped',
    });
    expect(memory.states.get(atelierNord)).toMatchObject({
      appliedSequence: 1,
      intakeStopped: true,
    });
    await expect(apply.execute(event('deleted', 2))).resolves.toEqual({
      outcome: 'applied',
      erasureEnqueued: true,
    });
    expect(memory.states.get(atelierNord)).toMatchObject({
      deletedAt: occurredAt,
      finalSequence: 2,
    });
  });

  it('records the tombstone with its erasure job, whatever the sequence applied, and drops later events', async () => {
    const memory = deletionMemory();
    const apply = new ApplyOrganizationDeletionEvent(memory.work);
    await apply.execute(event('cancelled', 5));

    await expect(apply.execute(event('deleted', 3))).resolves.toEqual({
      outcome: 'applied',
      erasureEnqueued: true,
    });
    expect(memory.states.get(atelierNord)).toMatchObject({
      deletedAt: occurredAt,
      intakeStopped: true,
    });
    expect([...memory.erasures]).toEqual([atelierNord]);
    await expect(apply.execute(event('cancelled', 9))).resolves.toEqual({
      outcome: 'dropped',
      erasureEnqueued: false,
    });
    expect(memory.states.get(atelierNord)?.intakeStopped).toBe(true);
  });

  it('enqueues nothing more for a redelivered final deletion once the job is kept', async () => {
    const memory = deletionMemory();
    const apply = new ApplyOrganizationDeletionEvent(memory.work);
    await apply.execute(event('deleted', 2));

    await expect(apply.execute(event('deleted', 2))).resolves.toEqual({
      outcome: 'dropped',
      erasureEnqueued: false,
    });
  });
});
