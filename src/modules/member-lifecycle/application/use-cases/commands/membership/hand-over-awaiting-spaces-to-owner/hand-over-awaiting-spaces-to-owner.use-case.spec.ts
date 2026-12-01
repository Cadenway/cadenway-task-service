import { describe, expect, it } from 'vitest';

import type { AwaitingSpaceHandoverBatch } from '../../../../models/clean-up/awaiting-space-handover-batch.model.js';
import { OwnerUnresolvedError } from '../../../../models/clean-up/owner-unresolved-error.model.js';
import type { SpaceHandoverBatch } from '../../../../models/clean-up/space-handover-batch.model.js';
import type { PrivateSpaceHandover } from '../../../../ports/outbound/spaces/space/private-space-handover.port.js';
import { HandOverAwaitingSpacesToOwner } from './hand-over-awaiting-spaces-to-owner.use-case.js';

/** Organization "Atelier Nord". */
const ATELIER_NORD: string = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

/**
 * A handover port that answers the given batches in order, or throws an error in their place.
 *
 * @param answers - The batches, or errors, in order.
 * @returns The port and the organizations it was called for.
 */
function handoverAnswering(answers: readonly (AwaitingSpaceHandoverBatch | Error)[]): {
  readonly spaces: PrivateSpaceHandover;
  readonly calls: string[];
} {
  const calls: string[] = [];
  const spaces: PrivateSpaceHandover = {
    handOverBatch: (): Promise<SpaceHandoverBatch> => Promise.resolve({ outcome: 'none-left' }),
    handOverAwaiting: (organizationId: string): Promise<AwaitingSpaceHandoverBatch> => {
      const answer: AwaitingSpaceHandoverBatch | Error | undefined = answers[calls.length];
      calls.push(organizationId);
      if (answer === undefined) {
        return Promise.reject(new Error('Called past the last batch.'));
      }
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  };
  return { spaces, calls };
}

describe('HandOverAwaitingSpacesToOwner: the owner-handover job, batch after batch', () => {
  it('runs batches until none is left, never stopping on a short one, and counts what it handed over', async () => {
    const { spaces, calls } = handoverAnswering([
      { outcome: 'handed-over', handedOver: 100 },
      { outcome: 'handed-over', handedOver: 7 },
      { outcome: 'none-left' },
    ]);

    const output = await new HandOverAwaitingSpacesToOwner(spaces).execute({
      organizationId: ATELIER_NORD,
    });

    expect(output).toEqual({ outcome: 'completed', spacesHandedOver: 107, batches: 2 });
    expect(calls).toEqual([ATELIER_NORD, ATELIER_NORD, ATELIER_NORD]);
  });

  it('fails the attempt with OwnerUnresolvedError when spaces await an owner the copy cannot name, so the queue retries it', async () => {
    const { spaces, calls } = handoverAnswering([
      { outcome: 'handed-over', handedOver: 100 },
      { outcome: 'owner-unknown' },
    ]);

    const attempt = new HandOverAwaitingSpacesToOwner(spaces).execute({
      organizationId: ATELIER_NORD,
    });

    await expect(attempt).rejects.toBeInstanceOf(OwnerUnresolvedError);
    await expect(attempt).rejects.toMatchObject({ spacesHandedOver: 100 });
    expect(calls).toHaveLength(2);
  });

  it('rejects with the error of a failed batch, after the committed ones, so the queue retries the job', async () => {
    const failure = new Error('canceling statement due to lock timeout');
    const { spaces, calls } = handoverAnswering([
      { outcome: 'handed-over', handedOver: 100 },
      failure,
    ]);

    await expect(
      new HandOverAwaitingSpacesToOwner(spaces).execute({ organizationId: ATELIER_NORD }),
    ).rejects.toBe(failure);
    expect(calls).toHaveLength(2);
  });

  it('starts no batch once the attempt is aborted', async () => {
    const { spaces, calls } = handoverAnswering([{ outcome: 'none-left' }]);
    const controller = new AbortController();
    controller.abort(new Error('expired'));

    await expect(
      new HandOverAwaitingSpacesToOwner(spaces).execute({
        organizationId: ATELIER_NORD,
        signal: controller.signal,
      }),
    ).rejects.toThrow('expired');
    expect(calls).toEqual([]);
  });
});
