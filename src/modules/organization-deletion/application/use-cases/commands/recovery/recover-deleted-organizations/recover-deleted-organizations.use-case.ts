import type { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import type { OrganizationDeletionLookup } from '../../../../../domain/value-objects/deletion/organization-deletion-lookup.value-object.js';
import type { OrganizationDeletionOutcome } from '../../../../../domain/value-objects/deletion/organization-deletion-outcome.value-object.js';
import type { DeletedOrganizationPage } from '../../../../models/recovery/deleted-organization-page.model.js';
import type { DeletionRecoveryPosition } from '../../../../models/recovery/deletion-recovery-position.model.js';
import type { OrganizationDeletionStates } from '../../../../models/recovery/organization-deletion-states.model.js';
import type { PendingOrganizationDeletionPage } from '../../../../models/recovery/pending-organization-deletion-page.model.js';
import type { OrganizationDeletionStore } from '../../../../models/transactions/organization-deletion-store.model.js';
import type { DeletedOrganizationsSource } from '../../../../ports/outbound/organizations/recovery/deleted-organizations-source.port.js';
import type { OrganizationDeletionStatesSource } from '../../../../ports/outbound/organizations/recovery/organization-deletion-states-source.port.js';
import type { OrganizationDeletionUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-deletion-unit-of-work.port.js';
import type { RecoverDeletedOrganizationsOutput } from './recover-deleted-organizations.output.js';

/**
 * Constant MAX_READS
 *
 * @description
 * Remote reads one run makes at most (tombstone pages, pending-deletion pages and lookups); the
 * next run goes on from the stored position.
 *
 * @type {number}
 */
const MAX_READS: number = 20;

/**
 * Constant LOOKUP_BATCH
 *
 * @description
 * Organizations confirmed per lookup: the maximum of `getOrganizationDeletionStatesInternal`.
 *
 * @type {number}
 */
const LOOKUP_BATCH: number = 100;

/**
 * Constant FULL_SCAN_INTERVAL_MS
 *
 * @description
 * Interval between the starts of two full scans: one day. A full scan is never reset, however long
 * it runs: it resumes from its checkpoint until it finishes, and the next one is then due at once
 * when it started a day ago or more.
 *
 * @type {number}
 */
const FULL_SCAN_INTERVAL_MS: number = 24 * 60 * 60 * 1_000;

/** The progress of one run, updated as it commits. */
interface RecoveryRun {
  // #region Properties
  /** The position stored by the last commit of this run, or read at its start. */
  committed: DeletionRecoveryPosition;

  /** The position the run works from. */
  position: DeletionRecoveryPosition;

  /** The remote reads made. */
  reads: number;

  /** The tombstones recorded. */
  recorded: number;

  /** The organizations whose intake a lookup started again. */
  readonly released: string[];

  /** The organizations the lookup answered `unknown`. */
  readonly unknown: string[];

  /** Whether a reconciliation read failed. */
  unavailable: boolean;
  // #endregion
}

/**
 * Class RecoverDeletedOrganizations
 *
 * @description
 * Recovers what the consumers of the deletion events missed, from organization-service:
 *
 * - the final deletions, from `GET /internal/v1/deleted-organizations`
 *   (`listDeletedOrganizationsInternal`): each tombstone listed is recorded as an
 *   `organization.deleted.v1` without sequence (`OrganizationDeletion.delete`, which the terminal
 *   fence does not drop) and its erasure job is enqueued, in one system transaction per page with
 *   the position reached; a tombstone already recorded changes nothing, and re-enqueues the erasure
 *   while it is unfinished. Between full scans a run goes on from the stored cursor, which moves
 *   only to a page's next one, so the last page is read again with the tombstones added after it;
 * - once a day, a full scan reads the tombstones again from the first page, since a deletion that
 *   commits during a read can sort behind the cursor, then reconciles the intake stops
 *   ("Reconciliation of the stops" of `asyncapi/organization-service.yaml`): step 1 pages
 *   `GET /internal/v1/pending-organization-deletions` to `nextCursor: null`, applying each listed
 *   scheduling as a missed `organization.deletion-scheduled.v1` and marking the organization as
 *   listed, in one transaction per page with the position; step 2, only once that export is
 *   complete, confirms each stop it did not list and that has no tombstone nor fence with
 *   `POST /internal/v1/organization-deletion-states/lookup`, 100 at a time, applying each answer
 *   (`OrganizationDeletion.reconcile`) in its own transaction, against the sequence the locked
 *   row holds then, so an event applied meanwhile wins.
 *
 * Every read of organization-service runs outside any transaction. A tombstone read that fails
 * fails the run, and the job retries. A reconciliation read that fails (an error, `404`, `503`)
 * keeps every stop and the position, and the next run tries again after reading the tombstones;
 * an `unknown` answer keeps the stop and is reported. The full scan, its step and its cursor are
 * stored, so a scan spans runs, and days if it must: it is never restarted for its age, and the
 * next full scan waits for it to finish. Each commit first checks, under the recovery lock, that
 * the stored position is the one this run last saw, and fails the run otherwise, so overlapping
 * runs never move it backwards.
 */
export class RecoverDeletedOrganizations {
  // #region Constructor
  /** Takes the unit of work of the deletion state, the two sources and the clock. */
  public constructor(
    private readonly work: OrganizationDeletionUnitOfWork,
    private readonly source: DeletedOrganizationsSource,
    private readonly states: OrganizationDeletionStatesSource,
    private readonly now: () => Date,
  ) {}
  // #endregion

  // #region Methods
  /** Runs at most `MAX_READS` remote reads from the stored position. */
  public async execute(signal?: AbortSignal): Promise<RecoverDeletedOrganizationsOutput> {
    if (!this.source.isConfigured()) return { outcome: 'unconfigured' };
    const stored: DeletionRecoveryPosition = await this.work.inSystem(
      (store: OrganizationDeletionStore) => store.recovery.read(),
      true,
    );
    const run: RecoveryRun = {
      committed: stored,
      position: this.startOf(stored),
      reads: 0,
      recorded: 0,
      released: [],
      unknown: [],
      unavailable: false,
    };
    await this.readTombstones(run, signal);
    if (run.position.reconciliationPhase === 'pending') await this.applyPending(run, signal);
    if (run.position.reconciliationPhase === 'lookup') await this.confirmStops(run, signal);
    return {
      outcome: 'recovered',
      pages: run.reads,
      recorded: run.recorded,
      released: run.released,
      unknown: run.unknown,
      reconciliationUnavailable: run.unavailable,
    };
  }

  /**
   * Reads the tombstone export from the cursor to its last page. At the end of the tombstones of
   * a full scan, the reconciliation starts with its step 1.
   */
  private async readTombstones(run: RecoveryRun, signal: AbortSignal | undefined): Promise<void> {
    while (run.reads < MAX_READS) {
      signal?.throwIfAborted();
      const position: DeletionRecoveryPosition = run.position;
      const page: DeletedOrganizationPage = await this.source.page(position.cursor);
      run.reads += 1;
      const next: DeletionRecoveryPosition =
        page.nextCursor !== null
          ? { ...position, cursor: page.nextCursor }
          : position.fullScanStartedAt !== null && position.reconciliationPhase === null
            ? { ...position, reconciliationPhase: 'pending', reconciliationCursor: null }
            : position;
      run.recorded += await this.commit(run, next, async (store: OrganizationDeletionStore) => {
        let added: number = 0;
        for (const item of page.items) {
          const current: OrganizationDeletion = await store.deletions.lock(item.organizationId);
          const [outcome, deleted]: readonly [OrganizationDeletionOutcome, OrganizationDeletion] =
            current.delete(null, item.deletedAt);
          if (outcome === 'applied') {
            await store.deletions.save(deleted);
            added += 1;
          }
          if (deleted.awaitsErasure()) await store.erasures.enqueue(item.organizationId);
        }
        return added;
      });
      if (page.nextCursor === null) return;
    }
  }

  /**
   * Step 1: pages the pending-deletion export to its end, applying each listed scheduling whose
   * sequence is greater than the applied one and marking each listed organization.
   */
  private async applyPending(run: RecoveryRun, signal: AbortSignal | undefined): Promise<void> {
    const scanStart: Date = RecoverDeletedOrganizations.scanStart(run.position);
    while (run.reads < MAX_READS) {
      signal?.throwIfAborted();
      const position: DeletionRecoveryPosition = run.position;
      let page: PendingOrganizationDeletionPage;
      try {
        page = await this.states.pendingPage(position.reconciliationCursor);
      } catch {
        run.unavailable = true;
        return;
      }
      run.reads += 1;
      const next: DeletionRecoveryPosition =
        page.nextCursor === null
          ? { ...position, reconciliationPhase: 'lookup', reconciliationCursor: null }
          : { ...position, reconciliationCursor: page.nextCursor };
      await this.commit(run, next, async (store: OrganizationDeletionStore) => {
        for (const item of page.items) {
          const current: OrganizationDeletion = await store.deletions.lock(item.organizationId);
          const [outcome, scheduled]: readonly [OrganizationDeletionOutcome, OrganizationDeletion] =
            current.schedule(item.deletionSequence, item.deleteAt);
          if (outcome === 'applied') await store.deletions.save(scheduled);
          await store.deletions.markListedAsPending(item.organizationId, scanStart);
        }
      });
      if (page.nextCursor === null) return;
    }
  }

  /**
   * Step 2: confirms the stops the complete pending-deletion export did not list, 100 at a time,
   * then finishes the full scan.
   */
  private async confirmStops(run: RecoveryRun, signal: AbortSignal | undefined): Promise<void> {
    const scanStart: Date = RecoverDeletedOrganizations.scanStart(run.position);
    while (run.reads < MAX_READS) {
      signal?.throwIfAborted();
      const position: DeletionRecoveryPosition = run.position;
      const stops: readonly string[] = await this.work.inSystem(
        (store: OrganizationDeletionStore) =>
          store.deletions.listUnlistedStops(scanStart, position.reconciliationCursor, LOOKUP_BATCH),
        true,
      );
      const last: string | undefined = stops.at(-1);
      if (last === undefined) {
        await this.commit(
          run,
          {
            ...position,
            fullScanStartedAt: null,
            lastFullScanAt: scanStart,
            reconciliationPhase: null,
            reconciliationCursor: null,
          },
          () => Promise.resolve(),
        );
        return;
      }
      let answer: OrganizationDeletionStates;
      try {
        answer = await this.states.lookup(stops);
      } catch {
        run.unavailable = true;
        return;
      }
      run.reads += 1;
      const unknown: ReadonlySet<string> = new Set(answer.unknown);
      for (const organizationId of stops) {
        signal?.throwIfAborted();
        if (unknown.has(organizationId)) {
          run.unknown.push(organizationId);
          continue;
        }
        const lookup: OrganizationDeletionLookup | undefined = answer.items.find(
          (item) => item.organizationId === organizationId,
        );
        if (lookup !== undefined && (await this.reconcile(organizationId, lookup))) {
          run.released.push(organizationId);
        }
      }
      await this.commit(run, { ...position, reconciliationCursor: last }, () => Promise.resolve());
    }
  }

  /**
   * Applies one lookup answer in its own transaction, to the row locked then; returns whether it
   * started the intake again.
   */
  private reconcile(organizationId: string, lookup: OrganizationDeletionLookup): Promise<boolean> {
    return this.work.inSystem(async (store: OrganizationDeletionStore) => {
      const current: OrganizationDeletion = await store.deletions.lock(organizationId);
      const next: OrganizationDeletion = current.reconcile(lookup);
      if (next === current) return false;
      await store.deletions.save(next);
      return current.snapshot.intakeStopped && !next.snapshot.intakeStopped;
    }, false);
  }

  /**
   * Runs `work` and stores `next` in one system transaction, once the recovery lock confirms the
   * stored position is still the one this run last saw.
   */
  private async commit<T>(
    run: RecoveryRun,
    next: DeletionRecoveryPosition,
    work: (store: OrganizationDeletionStore) => Promise<T>,
  ): Promise<T> {
    const expected: DeletionRecoveryPosition = run.committed;
    const result: T = await this.work.inSystem(async (store: OrganizationDeletionStore) => {
      const stored: DeletionRecoveryPosition = await store.recovery.lock();
      if (!RecoverDeletedOrganizations.samePosition(stored, expected)) {
        throw new Error('The deletion recovery position changed in a concurrent run.');
      }
      const value: T = await work(store);
      await store.recovery.save(next);
      return value;
    }, false);
    run.committed = next;
    run.position = next;
    return result;
  }

  /**
   * The position a run starts from: the full scan in progress, whatever its age, never reset; else
   * a new full scan once the last one started a day ago or more. A scan that took longer than a day
   * therefore finishes, and the next run starts the next one at once.
   */
  private startOf(stored: DeletionRecoveryPosition): DeletionRecoveryPosition {
    if (stored.fullScanStartedAt !== null) return stored;
    const now: Date = this.now();
    if (
      stored.lastFullScanAt !== null &&
      now.getTime() - stored.lastFullScanAt.getTime() < FULL_SCAN_INTERVAL_MS
    ) {
      return stored;
    }
    return {
      cursor: null,
      fullScanStartedAt: now,
      lastFullScanAt: stored.lastFullScanAt,
      reconciliationPhase: null,
      reconciliationCursor: null,
    };
  }

  /** The start of the full scan a reconciliation step belongs to. */
  private static scanStart(position: DeletionRecoveryPosition): Date {
    if (position.fullScanStartedAt === null) {
      throw new Error('A reconciliation step outside a full scan.');
    }
    return position.fullScanStartedAt;
  }

  /** Whether two positions are the same. */
  private static samePosition(a: DeletionRecoveryPosition, b: DeletionRecoveryPosition): boolean {
    return (
      a.cursor === b.cursor &&
      a.fullScanStartedAt?.getTime() === b.fullScanStartedAt?.getTime() &&
      a.lastFullScanAt?.getTime() === b.lastFullScanAt?.getTime() &&
      a.reconciliationPhase === b.reconciliationPhase &&
      a.reconciliationCursor === b.reconciliationCursor
    );
  }
  // #endregion
}
