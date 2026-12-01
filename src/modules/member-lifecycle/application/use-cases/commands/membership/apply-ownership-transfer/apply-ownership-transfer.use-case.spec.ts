import { describe, expect, it } from 'vitest';

import type { SpaceHandoverBatch } from '../../../../models/clean-up/space-handover-batch.model.js';
import type { MemberEventStore } from '../../../../models/transactions/member-event-store.model.js';
import type { MembershipCopy } from '../../../../ports/outbound/members/membership/membership-copy.port.js';
import type { PrivateSpaceHandover } from '../../../../ports/outbound/spaces/space/private-space-handover.port.js';
import type { MemberEventUnitOfWork } from '../../../../ports/outbound/transactions/membership/member-event-unit-of-work.port.js';
import type { ApplyMemberEventInput } from '../apply-member-event/apply-member-event.input.js';
import type { ApplyOwnershipTransferInput } from './apply-ownership-transfer.input.js';
import { ApplyOwnershipTransfer } from './apply-ownership-transfer.use-case.js';

/** Organization "Atelier Nord". */
const ATELIER_NORD: string = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

/** Camille Martin (CM), owner of Atelier Nord until the transfer. */
const CAMILLE = {
  memberId: '019a6b10-0000-7000-8000-000000000001',
  userId: '019a5f3c-0000-7000-8000-0000000000c1',
} as const;

/** Inès Robert (IR), admin of Atelier Nord who becomes its owner. */
const INES = {
  memberId: '019a6b10-0000-7000-8000-000000000002',
  userId: '019a5f3c-0000-7000-8000-0000000000c2',
} as const;

/** When organization-service committed the transfer. */
const OCCURRED_AT: Date = new Date('2026-11-09T08:45:00Z');

/**
 * Builds the transfer of Atelier Nord from one membership to another.
 *
 * @param previousOwner - The membership that was the owner.
 * @param newOwner - The membership that becomes the owner.
 * @returns The transfer, each membership at version 3.
 */
function transfer(
  previousOwner: { readonly memberId: string; readonly userId: string },
  newOwner: { readonly memberId: string; readonly userId: string },
): ApplyOwnershipTransferInput {
  return {
    organizationId: ATELIER_NORD,
    newOwner: { ...newOwner, membershipVersion: 3 },
    previousOwner: { ...previousOwner, membershipVersion: 3 },
    occurredAt: OCCURRED_AT,
  };
}

/** What the use case did, in order, with the role changes it gave the copy. */
interface Traced {
  // #region Properties
  /** The steps, in order: `begin`, the port calls, then `commit` or `rollback`. */
  readonly steps: string[];

  /** The changes the copy received, in order. */
  readonly changes: ApplyMemberEventInput[];

  /** The use case under test. */
  readonly useCase: ApplyOwnershipTransfer;
  // #endregion
}

/**
 * Wires the use case on a unit of work, a copy and a handover that write to one list of steps.
 *
 * @param failingMemberId - A membership whose change the copy refuses, if any.
 * @returns The steps, the changes and the use case.
 */
function traced(failingMemberId?: string): Traced {
  const steps: string[] = [];
  const changes: ApplyMemberEventInput[] = [];
  const store: MemberEventStore = {
    cleanUps: {
      enqueue: (): Promise<boolean> => {
        steps.push('enqueue');
        return Promise.resolve(true);
      },
      enqueueOwnerHandover: (): Promise<void> => {
        steps.push('enqueueOwnerHandover');
        return Promise.resolve();
      },
    },
  };
  const unitOfWork: MemberEventUnitOfWork = {
    run: async <TResult>(work: (scope: MemberEventStore) => Promise<TResult>): Promise<TResult> => {
      steps.push('begin');
      try {
        const result: TResult = await work(store);
        steps.push('commit');
        return result;
      } catch (error: unknown) {
        steps.push('rollback');
        throw error;
      }
    },
  };
  const memberships: MembershipCopy = {
    apply: (change: ApplyMemberEventInput): Promise<void> => {
      steps.push(`apply:${change.memberId}:${change.role}`);
      if (change.memberId === failingMemberId) {
        return Promise.reject(new Error('The membership names another account.'));
      }
      changes.push(change);
      return Promise.resolve();
    },
  };
  const spaces: PrivateSpaceHandover = {
    handOverBatch: (): Promise<SpaceHandoverBatch> => {
      steps.push('handOverBatch');
      return Promise.resolve({ outcome: 'none-left' });
    },
    handOverAwaiting: (organizationId: string): Promise<void> => {
      steps.push(`handOverAwaiting:${organizationId}`);
      return Promise.resolve();
    },
  };
  return {
    steps,
    changes,
    useCase: new ApplyOwnershipTransfer(unitOfWork, memberships, spaces),
  };
}

describe('ApplyOwnershipTransfer: both role changes in one transaction', () => {
  it('applies each membership as a role change of its membership version: owner for the new owner, admin for the previous one', async () => {
    const { changes, useCase } = traced();

    await useCase.execute(transfer(CAMILLE, INES));

    expect(changes).toEqual([
      {
        kind: 'role-changed',
        memberId: CAMILLE.memberId,
        organizationId: ATELIER_NORD,
        userId: CAMILLE.userId,
        role: 'admin',
        version: 3,
        occurredAt: OCCURRED_AT,
      },
      {
        kind: 'role-changed',
        memberId: INES.memberId,
        organizationId: ATELIER_NORD,
        userId: INES.userId,
        role: 'owner',
        version: 3,
        occurredAt: OCCURRED_AT,
      },
    ]);
  });

  it('applies both changes, then hands the awaiting spaces to the new owner, inside one unit of work', async () => {
    const { steps, useCase } = traced();

    await useCase.execute(transfer(CAMILLE, INES));

    expect(steps).toEqual([
      'begin',
      `apply:${CAMILLE.memberId}:admin`,
      `apply:${INES.memberId}:owner`,
      `handOverAwaiting:${ATELIER_NORD}`,
      'commit',
    ]);
  });

  it('applies the two memberships in the order of their ids whichever way the ownership moves', async () => {
    const { steps, useCase } = traced();

    await useCase.execute(transfer(INES, CAMILLE));

    expect(steps.filter((step: string): boolean => step.startsWith('apply:'))).toEqual([
      `apply:${CAMILLE.memberId}:owner`,
      `apply:${INES.memberId}:admin`,
    ]);
  });

  it('rolls the whole unit back when the copy refuses the second change, so neither stays', async () => {
    const { steps, useCase } = traced(INES.memberId);

    await expect(useCase.execute(transfer(CAMILLE, INES))).rejects.toThrow(
      'The membership names another account.',
    );

    expect(steps).toEqual([
      'begin',
      `apply:${CAMILLE.memberId}:admin`,
      `apply:${INES.memberId}:owner`,
      'rollback',
    ]);
  });

  it('enqueues no clean-up job: a transfer removes nobody', async () => {
    const { steps, useCase } = traced();

    await useCase.execute(transfer(CAMILLE, INES));

    expect(steps.some((step: string): boolean => step.startsWith('enqueue'))).toBe(false);
  });
});
