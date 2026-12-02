import { describe, expect, it } from 'vitest';

import { ImportStateError } from '../../errors/import/import-state.error.js';
import type { ImportAnalysis } from '../../value-objects/import/import-analysis.value-object.js';
import type { ImportResult } from '../../value-objects/import/import-result.value-object.js';
import { Import, PHASE_MS, READY_MS, RETENTION_MS } from './import.aggregate.js';

const ATELIER_NORD = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const CAMILLE = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e11';
const T0 = new Date('2026-11-08T10:12:00Z');
const at = (milliseconds: number): Date => new Date(T0.getTime() + milliseconds);

const ANALYSIS = { taskCount: 2, subtaskCount: 1, columns: [] } as unknown as ImportAnalysis;
const RESULT = { lists: [], issues: [] } as unknown as ImportResult;
const MAPPING = { statusMapping: [], memberMapping: [] };

function created(): Import {
  return Import.restore({
    id: '019a7010-5c6d-7e8f-9a0b-1c2d3e4f5a60',
    ...Import.create(
      {
        organizationId: ATELIER_NORD,
        createdBy: CAMILLE,
        uploadId: '019a7010-4b5c-7d6e-8f7a-9b0c1d2e3f50',
        source: 'csv',
        fileName: 'export-projets.csv',
        sizeBytes: 184_320,
        spaceId: '019a7000-1a2b-7c3d-8e4f-5a6b7c8d9e05',
        timeZone: 'Europe/Paris',
        dateOrder: 'day-first',
      },
      T0,
    ),
  });
}

function refusal(work: () => unknown): [string, string] {
  try {
    work();
  } catch (error: unknown) {
    if (error instanceof ImportStateError) return [error.reason, error.status];
    throw error;
  }
  throw new Error('Expected a refusal');
}

describe('Import: the lifecycle of the contract', () => {
  it('starts analyzing for ten minutes at version 1', () => {
    const fresh = created();
    expect(fresh.snapshot).toMatchObject({
      status: 'analyzing',
      version: 1,
      analysisGeneration: 1,
    });
    expect(fresh.expiresAt).toEqual(at(PHASE_MS));
  });

  it('becomes ready until 24 hours after its first analysis, a re-analysis keeping that deadline', () => {
    const ready = created().completeAnalysis(1, ANALYSIS, at(60_000));
    expect(ready.snapshot).toMatchObject({ status: 'ready', version: 2, analysis: ANALYSIS });
    expect(ready.expiresAt).toEqual(at(60_000 + READY_MS));
    const again = ready.remapColumns([{ index: 0, field: 'name' }], at(120_000));
    expect(again.snapshot).toMatchObject({
      status: 'analyzing',
      analysis: null,
      analysisGeneration: 2,
      version: 3,
    });
    const second = again.completeAnalysis(2, ANALYSIS, at(180_000));
    expect(second.expiresAt).toEqual(at(60_000 + READY_MS));
  });

  it('ignores a late job of an earlier analysis', () => {
    const again = created().completeAnalysis(1, ANALYSIS, at(1)).remapColumns([], at(2));
    expect(again.awaitsAnalysis(1)).toBe(false);
    expect(refusal(() => again.completeAnalysis(1, ANALYSIS, at(3)))).toEqual([
      'invalid-state',
      'analyzing',
    ]);
  });

  it('queues, runs and completes, ending readable for 30 days', () => {
    const queued = created().completeAnalysis(1, ANALYSIS, at(1)).start(MAPPING, 3, at(2));
    expect(queued.snapshot).toMatchObject({
      status: 'queued',
      mapping: MAPPING,
      progress: { done: 0, total: 3 },
    });
    const running = queued.beginRun(at(3));
    expect(running.beginRun(at(4))).toBe(running);
    const done = running.prepared(3, at(5)).complete(RESULT, at(6));
    expect(done.snapshot).toMatchObject({
      status: 'completed',
      progress: null,
      result: RESULT,
      endedAt: at(6),
    });
    expect(done.terminal).toBe(true);
    expect(done.isReadable(at(6 + RETENTION_MS - 1))).toBe(true);
    expect(done.isReadable(at(6 + RETENTION_MS))).toBe(false);
    expect(() => {
      done.requireReport();
    }).not.toThrow();
  });

  it('refuses columns and start outside ready with the conflict of the contract', () => {
    expect(refusal(() => created().start(MAPPING, 1, at(1)))).toEqual(['not-ready', 'analyzing']);
    const queued = created().completeAnalysis(1, ANALYSIS, at(1)).start(MAPPING, 1, at(2));
    expect(refusal(() => queued.remapColumns([], at(3)))).toEqual(['already-started', 'queued']);
    const failed = created().failAnalysis(1, 'file-missing', at(1));
    expect(failed.snapshot).toMatchObject({
      status: 'failed',
      failure: 'file-missing',
      analysis: null,
    });
    expect(refusal(() => failed.start(MAPPING, 1, at(2)))).toEqual(['ended', 'failed']);
    expect(
      refusal(() => {
        failed.requireReport();
      }),
    ).toEqual(['report-unavailable', 'failed']);
  });

  it('cancels before the write and answers a cancelled import again, but not an ended one', () => {
    const cancelled = created().cancel(at(1));
    expect(cancelled.snapshot).toMatchObject({ status: 'cancelled', version: 2 });
    expect(cancelled.cancel(at(2))).toBe(cancelled);
    const done = created()
      .completeAnalysis(1, ANALYSIS, at(1))
      .start(MAPPING, 1, at(2))
      .beginRun(at(3))
      .complete(RESULT, at(4));
    expect(refusal(() => done.cancel(at(5)))).toEqual(['not-cancellable', 'completed']);
  });

  it('fails an analysis or a run older than ten minutes and expires a ready import after 24 hours', () => {
    expect(created().settle(at(PHASE_MS - 1)).snapshot.status).toBe('analyzing');
    expect(created().settle(at(PHASE_MS)).snapshot).toMatchObject({
      status: 'failed',
      failure: 'timed-out',
    });
    const ready = created().completeAnalysis(1, ANALYSIS, at(1));
    expect(ready.settle(at(1 + READY_MS)).snapshot).toMatchObject({
      status: 'expired',
      failure: null,
    });
    const running = ready.start(MAPPING, 1, at(2)).beginRun(at(3));
    expect(running.settle(at(2 + PHASE_MS)).snapshot).toMatchObject({
      status: 'failed',
      failure: 'timed-out',
    });
  });

  it('expires an analysis that ends after the 24-hour deadline', () => {
    const again = created().completeAnalysis(1, ANALYSIS, at(1)).remapColumns([], at(2));
    expect(again.completeAnalysis(2, ANALYSIS, at(1 + READY_MS)).snapshot.status).toBe('expired');
  });

  it('leaves a terminal import unchanged when failed again', () => {
    const cancelled = created().cancel(at(1));
    expect(cancelled.fail('internal-error', at(2))).toBe(cancelled);
  });
});
