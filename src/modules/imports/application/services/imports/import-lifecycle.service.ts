import type { Import } from '../../../domain/aggregates/import/import.aggregate.js';
import { ImportRefusal } from '../../models/imports/import-refusal.model.js';
import type { ImportsStore } from '../../models/imports/imports-store.model.js';

/**
 * Loads and stores the imports of a person: the deadlines settled (`Import.settle`), and, whenever
 * an import reaches a terminal state, the deletion of its file enqueued in the same transaction
 * ("Storage deletes the file", `openapi/public/imports.yaml`). A write locks the row first; a read
 * locks it only when a deadline passed, so polling never waits for the write of a run.
 */
export class ImportLifecycle {
  // #region Methods
  /**
   * Loads one of the person's imports, settled; locked `FOR UPDATE` for a write.
   *
   * @throws {ImportRefusal} `import-not-found` for an unknown import, another person's, or one
   * ended more than 30 days ago.
   */
  public async load(
    store: ImportsStore,
    organizationId: string,
    userId: string,
    importId: string,
    now: Date,
    lock: boolean = true,
  ): Promise<Import> {
    const found = await store.imports.find(organizationId, importId, lock);
    if (found?.snapshot.createdBy !== userId || !found.isReadable(now)) {
      throw new ImportRefusal({ reason: 'import-not-found' });
    }
    return lock ? this.settle(store, found, now) : this.settleRead(store, found, now);
  }

  /** Settles the deadlines of an import already locked, and stores what changed. */
  public async settle(store: ImportsStore, found: Import, now: Date): Promise<Import> {
    const settled = found.settle(now);
    await this.persist(store, found, settled);
    return settled;
  }

  /** Settles an import read without lock, locking it only when a deadline passed. */
  public async settleRead(store: ImportsStore, found: Import, now: Date): Promise<Import> {
    if (found.settle(now) === found) return found;
    const locked = await store.imports.find(found.snapshot.organizationId, found.snapshot.id, true);
    return locked === null ? found : this.settle(store, locked, now);
  }

  /** Stores the next version of an import, and enqueues the deletion of its file once it ends. */
  public async persist(store: ImportsStore, before: Import, after: Import): Promise<void> {
    if (after === before) return;
    await store.imports.save(before, after);
    if (after.terminal && !before.terminal) {
      await store.jobs.enqueueSourceDeletion(
        after.snapshot.organizationId,
        after.snapshot.uploadId,
      );
    }
  }

  /**
   * Checks the optional `If-Match` of a write against the version read.
   *
   * @throws {ImportRefusal} `version-mismatch` with the current version.
   */
  public checkVersion(entry: Import, expected: readonly number[] | null): void {
    if (expected !== null && !expected.includes(entry.snapshot.version)) {
      throw new ImportRefusal({ reason: 'version-mismatch', version: entry.snapshot.version });
    }
  }
  // #endregion
}
