import { OrganizationDeletion } from '../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import type { OrganizationDeletionSnapshot } from '../../domain/value-objects/deletion/organization-deletion-snapshot.value-object.js';
import type { DeletionRecoveryPosition } from '../models/recovery/deletion-recovery-position.model.js';
import type { OrganizationDeletionStore } from '../models/transactions/organization-deletion-store.model.js';
import type { OrganizationDeletionUnitOfWork } from '../ports/outbound/transactions/deletion/organization-deletion-unit-of-work.port.js';

/** Atelier Nord, the organization of the mockup. */
export const atelierNord: string = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

/** An in-memory deletion state with what its transactions did. */
export interface DeletionMemory {
  // #region Properties
  /** The stored states, by organization, committed only when the work resolves. */
  readonly states: Map<string, OrganizationDeletionSnapshot>;

  /** The organizations whose erasure was enqueued, once each while kept. */
  readonly erasures: Set<string>;

  /** The start of the full scan whose pending-deletion export last listed each organization. */
  readonly pendingMarks: Map<string, number>;

  /** The stored recovery position. */
  position: DeletionRecoveryPosition;

  /** The transactions opened, by kind. */
  readonly transactions: string[];

  /** The deletion locks taken, `exclusive:<organization>` or `shared:<organization>`. */
  readonly locks: string[];

  /** The unit of work over this memory. */
  readonly work: OrganizationDeletionUnitOfWork;
  // #endregion
}

/** Builds an in-memory unit of work whose transactions commit or roll back as a whole. */
export function deletionMemory(): DeletionMemory {
  const memory: DeletionMemory = {
    states: new Map(),
    erasures: new Set(),
    pendingMarks: new Map(),
    position: {
      cursor: null,
      fullScanStartedAt: null,
      lastFullScanAt: null,
      reconciliationPhase: null,
      reconciliationCursor: null,
    },
    transactions: [],
    locks: [],
    work: {
      inTenant: (work) => run('tenant', work),
      inSystem: (work, readOnly) => run(readOnly ? 'system-read' : 'system', work),
    },
  };
  async function run<T>(
    kind: string,
    work: (store: OrganizationDeletionStore) => Promise<T>,
  ): Promise<T> {
    memory.transactions.push(kind);
    const states = new Map(memory.states);
    const erasures = new Set(memory.erasures);
    const pendingMarks = new Map(memory.pendingMarks);
    let position: DeletionRecoveryPosition = memory.position;
    const result: T = await work({
      deletions: {
        lock: (organizationId: string) => {
          memory.locks.push(`exclusive:${organizationId}`);
          const state = states.get(organizationId);
          return Promise.resolve(
            state === undefined
              ? OrganizationDeletion.initial(organizationId)
              : OrganizationDeletion.restore(state),
          );
        },
        find: (organizationId: string, lock: 'shared' | 'none') => {
          if (lock === 'shared') memory.locks.push(`shared:${organizationId}`);
          const state = states.get(organizationId);
          return Promise.resolve(state === undefined ? null : OrganizationDeletion.restore(state));
        },
        save: (state: OrganizationDeletion) => {
          states.set(state.snapshot.organizationId, state.snapshot);
          return Promise.resolve();
        },
        markListedAsPending: (organizationId: string, scanStartedAt: Date) => {
          pendingMarks.set(organizationId, scanStartedAt.getTime());
          return Promise.resolve();
        },
        listUnlistedStops: (scanStartedAt: Date, after: string | null, limit: number) =>
          Promise.resolve(
            [...states.values()]
              .filter(
                (state) =>
                  state.intakeStopped &&
                  state.deletedAt === null &&
                  !state.finalDeletionObserved &&
                  pendingMarks.get(state.organizationId) !== scanStartedAt.getTime() &&
                  (after === null || state.organizationId > after),
              )
              .sort((a, b) => a.organizationId.localeCompare(b.organizationId))
              .slice(0, limit)
              .map((state) => state.organizationId),
          ),
      },
      erasures: {
        enqueue: (organizationId: string) => {
          const inserted = !erasures.has(organizationId);
          erasures.add(organizationId);
          return Promise.resolve(inserted);
        },
      },
      recovery: {
        read: () => Promise.resolve(position),
        lock: () => Promise.resolve(position),
        save: (next: DeletionRecoveryPosition) => {
          position = next;
          return Promise.resolve();
        },
      },
    });
    memory.states.clear();
    for (const [key, value] of states) memory.states.set(key, value);
    memory.erasures.clear();
    for (const value of erasures) memory.erasures.add(value);
    memory.pendingMarks.clear();
    for (const [key, value] of pendingMarks) memory.pendingMarks.set(key, value);
    memory.position = position;
    return result;
  }
  return memory;
}
