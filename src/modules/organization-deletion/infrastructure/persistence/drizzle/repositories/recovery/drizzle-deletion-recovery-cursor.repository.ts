import type { TransactionDatabase } from '@cadenway/nest-common/database';
import { sql } from 'drizzle-orm';

import type { DeletionRecoveryPosition } from '../../../../../application/models/recovery/deletion-recovery-position.model.js';
import type { DeletionRecoveryCursor } from '../../../../../application/ports/outbound/persistence/recovery/deletion-recovery-cursor.port.js';
import { organizationDeletionRecovery } from '../../schemas/recovery/organization-deletion-recovery.schema.js';

/** `DeletionRecoveryCursor` on the singleton row of `organization_deletion_recovery`. */
export class DrizzleDeletionRecoveryCursor implements DeletionRecoveryCursor {
  // #region Constructor
  /** Binds the cursor to the query builders of the transaction. */
  public constructor(private readonly db: TransactionDatabase) {}
  // #endregion

  // #region Methods
  /** Reads the stored position, the first page without full scan before the first stored page. */
  public async read(): Promise<DeletionRecoveryPosition> {
    const [row] = await this.db
      .select({
        cursor: organizationDeletionRecovery.cursor,
        reconciliationPhase: organizationDeletionRecovery.reconciliationPhase,
        reconciliationCursor: organizationDeletionRecovery.reconciliationCursor,
        fullScanStartedAt: organizationDeletionRecovery.fullScanStartedAt,
        lastFullScanAt: organizationDeletionRecovery.lastFullScanAt,
      })
      .from(organizationDeletionRecovery);
    if (row === undefined) {
      return {
        cursor: null,
        fullScanStartedAt: null,
        lastFullScanAt: null,
        reconciliationPhase: null,
        reconciliationCursor: null,
      };
    }
    const { reconciliationPhase } = row;
    if (
      reconciliationPhase !== null &&
      reconciliationPhase !== 'pending' &&
      reconciliationPhase !== 'lookup'
    ) {
      throw new Error('The stored reconciliation phase is not known.');
    }
    return { ...row, reconciliationPhase };
  }

  /**
   * Takes the transaction-scoped advisory lock of the recovery, which holds even before the row
   * exists, then reads the position.
   */
  public async lock(): Promise<DeletionRecoveryPosition> {
    await this.db.execute(
      sql`select pg_advisory_xact_lock(hashtextextended('organization-deletion-recovery', 0))`,
    );
    return this.read();
  }

  /** Stores the position, inserting the row the first time. */
  public async save(position: DeletionRecoveryPosition): Promise<void> {
    const { cursor, fullScanStartedAt, lastFullScanAt, reconciliationPhase, reconciliationCursor } =
      position;
    await this.db
      .insert(organizationDeletionRecovery)
      .values({
        singleton: true,
        cursor,
        fullScanStartedAt,
        lastFullScanAt,
        reconciliationPhase,
        reconciliationCursor,
      })
      .onConflictDoUpdate({
        target: organizationDeletionRecovery.singleton,
        set: {
          cursor,
          fullScanStartedAt,
          lastFullScanAt,
          reconciliationPhase,
          reconciliationCursor,
          updatedAt: sql`now()`,
        },
      });
  }
  // #endregion
}
