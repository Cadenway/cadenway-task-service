import { analyzeDocument } from '../../../../../domain/policies/mapping/import-analysis.policy.js';
import { readSource } from '../../../../../domain/policies/parsing/source-reading.policy.js';
import type { ImportAnalysis } from '../../../../../domain/value-objects/import/import-analysis.value-object.js';
import type { ImportFailureCode } from '../../../../../domain/value-objects/import/import-failure-code.value-object.js';
import type { ImportReadingOptions } from '../../../../../domain/value-objects/import/import-reading-options.value-object.js';
import { UNCHANGED_SPACE_STATUSES } from '../../../../../domain/value-objects/import/import-space-statuses.value-object.js';
import type { ImportSpaceStatuses } from '../../../../../domain/value-objects/import/import-space-statuses.value-object.js';
import type { ImportMembers } from '../../../../ports/outbound/members/imports/import-members.port.js';
import type { ImportSpaces } from '../../../../ports/outbound/spaces/imports/import-spaces.port.js';
import type { ImportSourceStorage } from '../../../../ports/outbound/storage/imports/import-source-storage.port.js';
import type { ImportsUnitOfWork } from '../../../../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import { ImportLifecycle } from '../../../../services/imports/import-lifecycle.service.js';
import type { AnalyzeImportInput } from './analyze-import.input.js';

/** What the analysis reads before it leaves the transaction. */
interface Pending {
  // #region Properties
  /** The reservation that names the file in Storage. */
  readonly uploadId: string;

  /** How the file is read. */
  readonly options: ImportReadingOptions;

  /** The statuses of the target space the suggestions are made for. */
  readonly statuses: ImportSpaceStatuses;
  // #endregion
}

/**
 * The analysis job of one generation of an import (step 4 of "Flow", `openapi/public/imports.yaml`):
 * reads the file through Storage as task-service's system actor, outside any transaction, reads
 * it (`readSource`) and analyzes it for the statuses the target space uses, then stores the
 * analysis (`ready`) or the failure in a transaction that finds the import still waiting for this
 * generation; a job of an earlier generation, or of an import cancelled, settled or analyzed
 * meanwhile, changes nothing. A file Storage does not have fails the import with `file-missing`;
 * an error of Storage is retried, and fails it with `internal-error` on the last attempt.
 */
export class AnalyzeImport {
  // #region Properties
  /** Settles and stores imports. */
  private readonly lifecycle = new ImportLifecycle();
  // #endregion

  // #region Constructor
  /** Binds the transaction, Storage, the membership copy and the spaces. */
  public constructor(
    private readonly work: ImportsUnitOfWork,
    private readonly storage: ImportSourceStorage,
    private readonly members: ImportMembers,
    private readonly spaces: ImportSpaces,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Analyzes the file of the import. On the last attempt, any failure (Storage, the database, a
   * defect) fails the import with `internal-error` in a transaction of its own; when even that
   * cannot be written, the error ends the job as a dead letter and `ReconcileImports` settles the
   * import once its deadline passed.
   *
   * @throws {Error} When something fails before the last attempt: the job retries.
   */
  public async execute(input: AnalyzeImportInput): Promise<void> {
    try {
      await this.analyze(input);
    } catch (error: unknown) {
      if (!input.lastAttempt) throw error;
      await this.store(input, { failure: 'internal-error' });
    }
  }

  /** Reads, analyzes and stores the outcome of the generation. */
  private async analyze(input: AnalyzeImportInput): Promise<void> {
    const pending = await this.prepare(input);
    if (pending === null) return;
    const content = await this.storage.read(input.organizationId, pending.uploadId, input.signal);
    if (content.kind === 'missing') {
      await this.store(input, { failure: 'file-missing' });
      return;
    }
    const reading = readSource(content.bytes, pending.options);
    await this.store(
      input,
      reading.kind === 'failed'
        ? { failure: reading.failure }
        : { analysis: analyzeDocument(reading.document, pending.statuses) },
    );
  }

  /** Stores the analysis or the failure while the import still waits for this generation. */
  private async store(
    input: AnalyzeImportInput,
    outcome: { readonly analysis: ImportAnalysis } | { readonly failure: ImportFailureCode },
  ): Promise<void> {
    await this.work.run(async (store): Promise<void> => {
      const found = await store.imports.find(input.organizationId, input.importId, true);
      if (found === null) return;
      const now = await store.clock.now();
      const settled = await this.lifecycle.settle(store, found, now);
      if (!settled.awaitsAnalysis(input.generation)) return;
      const next =
        'analysis' in outcome
          ? settled.completeAnalysis(input.generation, outcome.analysis, now)
          : settled.failAnalysis(input.generation, outcome.failure, now);
      await this.lifecycle.persist(store, settled, next);
    });
  }

  /** Reads what the analysis needs, or `null` when the import no longer waits for it. */
  private async prepare(input: AnalyzeImportInput): Promise<Pending | null> {
    return this.work.run(async (store): Promise<Pending | null> => {
      const found = await store.imports.find(input.organizationId, input.importId, true);
      if (found === null) return null;
      const settled = await this.lifecycle.settle(store, found, await store.clock.now());
      if (!settled.awaitsAnalysis(input.generation)) return null;
      const state = settled.snapshot;
      const role = await this.members.roleOf(input.organizationId, state.createdBy, false);
      const space =
        role === null
          ? null
          : await this.spaces.resolve(
              input.organizationId,
              { userId: state.createdBy, role },
              state.spaceId,
              false,
            );
      return {
        uploadId: state.uploadId,
        options: {
          source: state.source,
          fileName: state.fileName,
          timeZone: state.timeZone,
          dateOrder: state.dateOrder,
          columnFields: state.columnFields,
        },
        statuses: space?.outcome === 'seen' ? space.statuses : UNCHANGED_SPACE_STATUSES,
      };
    });
  }
  // #endregion
}
