import { ImportStateError } from '../../errors/import/import-state.error.js';
import { TERMINAL_IMPORT_STATUSES } from '../../value-objects/import/import-lifecycle-status.value-object.js';
import type { ColumnField } from '../../value-objects/import/column-field.value-object.js';
import type { ImportAnalysis } from '../../value-objects/import/import-analysis.value-object.js';
import type { ImportDateOrder } from '../../value-objects/import/import-date-order.value-object.js';
import type { ImportDraft } from '../../value-objects/import/import-draft.value-object.js';
import type { ImportFailureCode } from '../../value-objects/import/import-failure-code.value-object.js';
import type { ImportMapping } from '../../value-objects/import/import-mapping.value-object.js';
import type { ImportResult } from '../../value-objects/import/import-result.value-object.js';
import type { ImportSource } from '../../value-objects/import/import-source.value-object.js';
import type { ImportState } from '../../value-objects/import/import-state.value-object.js';

/** Milliseconds an analysis or a run may last before it fails with `timed-out` ("Bounds"). */
export const PHASE_MS: number = 10 * 60_000;

/** Milliseconds a `ready` import waits for `start` after its first analysis ("Bounds"). */
export const READY_MS: number = 24 * 60 * 60_000;

/** Milliseconds an ended import stays readable (`Import`: "30 days after it ends"). */
export const RETENTION_MS: number = 30 * 24 * 60 * 60_000;

/** Adds milliseconds to an instant. */
function after(instant: Date, milliseconds: number): Date {
  return new Date(instant.getTime() + milliseconds);
}

/**
 * Class Import
 *
 * @description
 * The lifecycle of an import (`ImportStatus` of `openapi/public/imports.yaml`): `analyzing`, then
 * `ready` with its analysis, back to `analyzing` for a column re-analysis, `queued` with its
 * mapping, `running`, then one of the terminal states `completed`, `failed`, `cancelled` or
 * `expired`. Every change returns the import at the next version; a deadline passed settles it
 * first (`settle`): an analysis or a run older than 10 minutes fails with `timed-out`, a `ready`
 * import older than 24 hours after its first analysis expires. Time comes in as an argument.
 */
export class Import {
  // #region Constructor
  /** Wraps a checked state. */
  private constructor(public readonly snapshot: ImportState) {}
  // #endregion

  // #region Properties
  /** Whether the import is in a terminal state. */
  public get terminal(): boolean {
    return TERMINAL_IMPORT_STATUSES.includes(this.snapshot.status);
  }

  /**
   * The `expiresAt` of the contract: while `ready`, when it expires unstarted; once terminal, when
   * it stops being readable; otherwise the deadline of the current phase.
   */
  public get expiresAt(): Date {
    const { status, readyDeadline, endedAt, phaseDeadline } = this.snapshot;
    if (status === 'ready' && readyDeadline !== null) return readyDeadline;
    if (endedAt !== null) return after(endedAt, RETENTION_MS);
    return phaseDeadline;
  }
  // #endregion

  // #region Methods
  /** Drafts a new import, `analyzing` for 10 minutes at most. */
  public static create(
    input: {
      readonly organizationId: string;
      readonly createdBy: string;
      readonly uploadId: string;
      readonly source: ImportSource;
      readonly fileName: string;
      readonly sizeBytes: number;
      readonly spaceId: string;
      readonly timeZone: string;
      readonly dateOrder: ImportDateOrder;
    },
    now: Date,
  ): ImportDraft {
    return {
      ...input,
      status: 'analyzing',
      analysis: null,
      columnFields: null,
      analysisGeneration: 1,
      mapping: null,
      progress: null,
      result: null,
      failure: null,
      createdAt: now,
      updatedAt: now,
      phaseDeadline: after(now, PHASE_MS),
      readyDeadline: null,
      endedAt: null,
      version: 1,
    };
  }

  /** Rebuilds a stored import. */
  public static restore(state: ImportState): Import {
    if (state.version < 1 || state.analysisGeneration < 1) {
      throw new ImportStateError('invalid-state', state.status);
    }
    return new Import(state);
  }

  /** Whether the import is still readable: not terminal, or ended less than 30 days ago. */
  public isReadable(now: Date): boolean {
    const { endedAt } = this.snapshot;
    return endedAt === null || after(endedAt, RETENTION_MS) > now;
  }

  /**
   * Applies a deadline already passed: an analysis or a run older than 10 minutes fails with
   * `timed-out`, a `ready` import 24 hours after its first analysis expires.
   *
   * @returns The settled import, or this one when no deadline passed.
   */
  public settle(now: Date): Import {
    const { status, phaseDeadline, readyDeadline } = this.snapshot;
    if (status === 'ready' && readyDeadline !== null && now >= readyDeadline) {
      return this.end('expired', null, now);
    }
    if (
      (status === 'analyzing' || status === 'queued' || status === 'running') &&
      now >= phaseDeadline
    ) {
      return this.end('failed', 'timed-out', now);
    }
    return this;
  }

  /** Whether a job of this analysis generation still has work to do. */
  public awaitsAnalysis(generation: number): boolean {
    return this.snapshot.status === 'analyzing' && this.snapshot.analysisGeneration === generation;
  }

  /**
   * Stores the analysis of the current generation: the import becomes `ready` until 24 hours after
   * its first analysis, or `expired` when that deadline passed meanwhile.
   */
  public completeAnalysis(generation: number, analysis: ImportAnalysis, now: Date): Import {
    if (!this.awaitsAnalysis(generation))
      throw new ImportStateError('invalid-state', this.snapshot.status);
    const readyDeadline = this.snapshot.readyDeadline ?? after(now, READY_MS);
    if (now >= readyDeadline) return this.end('expired', null, now);
    return this.next({ status: 'ready', analysis, readyDeadline }, now);
  }

  /** Fails the analysis of the current generation with the reason the reading gave. */
  public failAnalysis(generation: number, failure: ImportFailureCode, now: Date): Import {
    if (!this.awaitsAnalysis(generation))
      throw new ImportStateError('invalid-state', this.snapshot.status);
    return this.end('failed', failure, now);
  }

  /**
   * Refuses a `columns` or `start` request outside `ready`: `not-ready` while analyzing,
   * `already-started` once started, `ended` once failed, cancelled or expired.
   */
  public requireReady(): void {
    const { status } = this.snapshot;
    if (status === 'ready') return;
    if (status === 'analyzing') throw new ImportStateError('not-ready', status);
    if (status === 'queued' || status === 'running' || status === 'completed') {
      throw new ImportStateError('already-started', status);
    }
    throw new ImportStateError('ended', status);
  }

  /**
   * Sends a `ready` import back to `analyzing` with the fields of its columns: a new analysis
   * generation with 10 minutes to finish; the 24-hour deadline of the first analysis stays.
   */
  public remapColumns(fields: readonly ColumnField[], now: Date): Import {
    this.requireReady();
    return this.next(
      {
        status: 'analyzing',
        analysis: null,
        columnFields: fields,
        analysisGeneration: this.snapshot.analysisGeneration + 1,
        phaseDeadline: after(now, PHASE_MS),
      },
      now,
    );
  }

  /** Queues a `ready` import with its mapping, the run having 10 minutes to finish. */
  public start(mapping: ImportMapping, total: number, now: Date): Import {
    this.requireReady();
    return this.next(
      {
        status: 'queued',
        mapping,
        progress: { done: 0, total },
        phaseDeadline: after(now, PHASE_MS),
      },
      now,
    );
  }

  /** Marks the run begun; a retried run of a `running` import changes nothing. */
  public beginRun(now: Date): Import {
    if (this.snapshot.status === 'running') return this;
    if (this.snapshot.status !== 'queued')
      throw new ImportStateError('invalid-state', this.snapshot.status);
    return this.next({ status: 'running' }, now);
  }

  /** Records that every task is prepared before the write begins. */
  public prepared(done: number, now: Date): Import {
    if (this.snapshot.status !== 'running')
      throw new ImportStateError('invalid-state', this.snapshot.status);
    const progress = this.snapshot.progress;
    if (progress?.done === done) return this;
    return this.next({ progress: { done, total: progress?.total ?? done } }, now);
  }

  /** Completes a running import with what it wrote. */
  public complete(result: ImportResult, now: Date): Import {
    if (this.snapshot.status !== 'running')
      throw new ImportStateError('invalid-state', this.snapshot.status);
    return this.end('completed', null, now, result);
  }

  /** Fails an import that is not terminal; a terminal one is returned unchanged. */
  public fail(failure: ImportFailureCode, now: Date): Import {
    return this.terminal ? this : this.end('failed', failure, now);
  }

  /**
   * Cancels an import before its write: nothing was written. A cancelled import is returned
   * unchanged; a `completed`, `failed` or `expired` one is refused (`not-cancellable`).
   */
  public cancel(now: Date): Import {
    const { status } = this.snapshot;
    if (status === 'cancelled') return this;
    if (this.terminal) throw new ImportStateError('not-cancellable', status);
    return this.end('cancelled', null, now);
  }

  /** Refuses the report of an import that is not `completed`. */
  public requireReport(): void {
    if (this.snapshot.status !== 'completed') {
      throw new ImportStateError('report-unavailable', this.snapshot.status);
    }
  }

  /** Moves to a terminal state: the progress is cleared, the end instant recorded. */
  private end(
    status: 'completed' | 'failed' | 'cancelled' | 'expired',
    failure: ImportFailureCode | null,
    now: Date,
    result: ImportResult | null = null,
  ): Import {
    return this.next({ status, failure, result, progress: null, endedAt: now }, now);
  }

  /** The next version with the given changes. */
  private next(changes: Partial<ImportState>, now: Date): Import {
    return new Import({
      ...this.snapshot,
      ...changes,
      updatedAt: now,
      version: this.snapshot.version + 1,
    });
  }
  // #endregion
}
