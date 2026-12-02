import { RETENTION_MS } from '../../../../../domain/aggregates/import/import.aggregate.js';
import { toImportView } from '../../../../mappers/imports/import-view.mapper.js';
import type { ImportMembers } from '../../../../ports/outbound/members/imports/import-members.port.js';
import type { ImportsUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import { refusingImports } from '../../../../services/imports/import-refusals.service.js';
import { ImportAccess } from '../../../../services/imports/import-access.service.js';
import { ImportLifecycle } from '../../../../services/imports/import-lifecycle.service.js';
import type { ListImportsInput } from './list-imports.input.js';
import type { ListImportsOutput } from './list-imports.output.js';

/**
 * Lists the person's imports in the organization, newest first by `(createdAt, id)`
 * (`listImportsInternal`), those ended more than 30 days ago left out. Each import on the page is
 * settled as `GetImport` settles one. The page is read one row beyond its size to know whether
 * another follows.
 */
export class ListImports {
  // #region Properties
  /** Checks the person in the membership copy. */
  private readonly access: ImportAccess;

  /** Settles imports. */
  private readonly lifecycle = new ImportLifecycle();
  // #endregion

  // #region Constructor
  /** Binds the transaction and the membership copy. */
  public constructor(
    private readonly work: ImportsUnitOfWork,
    members: ImportMembers,
  ) {
    this.access = new ImportAccess(members);
  }
  // #endregion

  // #region Methods
  /**
   * Reads one page.
   *
   * @throws {ImportRefusal} `organization-not-found`.
   */
  public async execute(input: ListImportsInput): Promise<ListImportsOutput> {
    return refusingImports(() =>
      this.work.run(async (store): Promise<ListImportsOutput> => {
        await this.access.require(input.organizationId, input.actorUserId, false);
        const now = await store.clock.now();
        const rows = await store.imports.page(
          input.organizationId,
          input.actorUserId,
          input.after,
          input.limit + 1,
          new Date(now.getTime() - RETENTION_MS),
        );
        const page = rows.slice(0, input.limit);
        const items = [];
        for (const row of page) {
          const settled = await this.lifecycle.settleRead(store, row, now);
          if (settled.isReadable(now)) items.push(toImportView(settled));
        }
        const last = page.at(-1);
        return {
          items,
          next:
            rows.length > input.limit && last !== undefined
              ? { createdAt: last.snapshot.createdAt, id: last.snapshot.id }
              : null,
        };
      }),
    );
  }
  // #endregion
}
