import { OrganizationDeletion } from '../../../../../domain/aggregates/deletion/organization-deletion.aggregate.js';
import type { OrganizationDeletionOutcome } from '../../../../../domain/value-objects/deletion/organization-deletion-outcome.value-object.js';
import type { DeletedOrganizationPage } from '../../../../models/recovery/deleted-organization-page.model.js';
import type { DeletionRecoveryPosition } from '../../../../models/recovery/deletion-recovery-position.model.js';
import type { OrganizationDeletionStore } from '../../../../models/transactions/organization-deletion-store.model.js';
import type { DeletedOrganizationsSource } from '../../../../ports/outbound/organizations/recovery/deleted-organizations-source.port.js';
import type { OrganizationDeletionUnitOfWork } from '../../../../ports/outbound/transactions/deletion/organization-deletion-unit-of-work.port.js';
import type { RecoverDeletedOrganizationsOutput } from './recover-deleted-organizations.output.js';

/**
 * Constant MAX_PAGES
 *
 * @description
 * Pages one run reads at most (100 tombstones each); the next run goes on from the stored cursor.
 *
 * @type {number}
 */
const MAX_PAGES: number = 20;

/**
 * Constant FULL_SCAN_INTERVAL_MS
 *
 * @description
 * Interval between the starts of two full scans of the export from its first page: one day.
 *
 * @type {number}
 */
const FULL_SCAN_INTERVAL_MS: number = 24 * 60 * 60 * 1_000;

/**
 * Constant MAX_RELEASED
 *
 * @description
 * Stops one finished full scan releases at most; the next full scan releases the others.
 *
 * @type {number}
 */
const MAX_RELEASED: number = 100;

/**
 * Class RecoverDeletedOrganizations
 *
 * @description
 * Recovers the final deletions the consumer of `organization.deleted.v1` missed, from
 * `GET /internal/v1/deleted-organizations` of organization-service
 * (`listDeletedOrganizationsInternal`): each tombstone listed is recorded as an
 * `organization.deleted.v1` without sequence (`OrganizationDeletion.delete`) and its erasure job is
 * enqueued, in one system transaction per page with the position reached; a tombstone already
 * recorded changes nothing, and re-enqueues the erasure while it is unfinished.
 *
 * Between full scans a run goes on from the stored cursor, which moves only to a page's next one:
 * the last page ends with `nextCursor: null`, so the next run reads it again, harmlessly, then the
 * tombstones added after it. Once a day a full scan reads the export again from its first page,
 * since a deletion that commits during a read can sort behind the cursor; it can span runs, and
 * its start is stored. The page that finishes a full scan also starts again, in its transaction,
 * the intake of the organizations whose stop outlived its deletion (`releaseExpiredStops`).
 *
 * The HTTP read runs outside any transaction. One job runs per occurrence of the schedule; two runs
 * that overlap anyway record the same tombstones twice, which changes nothing.
 */
export class RecoverDeletedOrganizations {
  // #region Constructor
  /** Takes the unit of work of the deletion state, the tombstone export and the clock. */
  public constructor(
    private readonly work: OrganizationDeletionUnitOfWork,
    private readonly source: DeletedOrganizationsSource,
    private readonly now: () => Date,
  ) {}
  // #endregion

  // #region Methods
  /** Reads the export from the stored position and records each tombstone. */
  public async execute(signal?: AbortSignal): Promise<RecoverDeletedOrganizationsOutput> {
    if (!this.source.isConfigured()) return { outcome: 'unconfigured' };
    const stored: DeletionRecoveryPosition = await this.work.inSystem(
      (store: OrganizationDeletionStore) => store.recovery.read(),
      true,
    );
    let position: DeletionRecoveryPosition = this.startOf(stored);
    let pages: number = 0;
    let recorded: number = 0;
    const released: string[] = [];
    while (pages < MAX_PAGES) {
      signal?.throwIfAborted();
      const page: DeletedOrganizationPage = await this.source.page(position.cursor);
      pages += 1;
      const scanStart: Date | null = page.nextCursor === null ? position.fullScanStartedAt : null;
      const next: DeletionRecoveryPosition =
        page.nextCursor !== null
          ? { ...position, cursor: page.nextCursor }
          : scanStart !== null
            ? { ...position, fullScanStartedAt: null, lastFullScanAt: scanStart }
            : position;
      const result = await this.work.inSystem(async (store: OrganizationDeletionStore) => {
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
        await store.recovery.save(next);
        const freed: readonly string[] =
          scanStart === null
            ? []
            : await RecoverDeletedOrganizations.releaseExpiredStops(store, scanStart);
        return { added, freed };
      }, false);
      recorded += result.added;
      released.push(...result.freed);
      position = next;
      if (page.nextCursor === null) break;
    }
    return { outcome: 'recovered', pages, recorded, released };
  }

  /**
   * Starts again the intake a scheduling stopped when the full scan that started at `scanStart`
   * and just finished, a day or more after its `deleteAt`, listed no tombstone of the organization:
   * the cancellation was missed, or the deletion is no longer pending. Each candidate is locked and
   * checked again, so a deletion event committed meanwhile wins.
   */
  private static async releaseExpiredStops(
    store: OrganizationDeletionStore,
    scanStart: Date,
  ): Promise<readonly string[]> {
    const candidates: readonly string[] = await store.deletions.listReleasableStops(
      OrganizationDeletion.releasableBefore(scanStart),
      MAX_RELEASED,
    );
    const released: string[] = [];
    for (const organizationId of candidates) {
      const locked: OrganizationDeletion = await store.deletions.lock(organizationId);
      const next: OrganizationDeletion = locked.releaseExpiredStop(scanStart);
      if (next !== locked) {
        await store.deletions.save(next);
        released.push(organizationId);
      }
    }
    return released;
  }

  /** The position a run starts from: a new full scan when the last one started a day ago or more. */
  private startOf(stored: DeletionRecoveryPosition): DeletionRecoveryPosition {
    if (stored.fullScanStartedAt !== null) return stored;
    const now: Date = this.now();
    if (
      stored.lastFullScanAt !== null &&
      now.getTime() - stored.lastFullScanAt.getTime() < FULL_SCAN_INTERVAL_MS
    ) {
      return stored;
    }
    return { ...stored, cursor: null, fullScanStartedAt: now };
  }
  // #endregion
}
