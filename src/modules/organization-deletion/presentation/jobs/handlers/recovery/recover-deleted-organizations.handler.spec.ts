import type { Job } from '@cadenway/nest-jobs/runtime';
import { describe, expect, it, vi } from 'vitest';

import { EraseOrganizationHandler } from '../erasure/erase-organization.handler.js';
import { RecoverDeletedOrganizationsHandler } from './recover-deleted-organizations.handler.js';

function job(organizationId: string | null): Job {
  return {
    id: 'job-1',
    queue: 'queue',
    payload: {},
    organizationId,
    attempt: 1,
    signal: new AbortController().signal,
  };
}

function recovery(enabled: boolean) {
  const workers = { work: vi.fn().mockResolvedValue(undefined) };
  const scheduler = {
    schedule: vi.fn().mockResolvedValue(undefined),
    unschedule: vi.fn().mockResolvedValue(undefined),
  };
  const recover = {
    execute: vi.fn().mockResolvedValue({
      outcome: 'recovered',
      pages: 1,
      recorded: 0,
      released: [],
      unknown: [],
      reconciliationUnavailable: false,
    }),
  };
  const handler = new RecoverDeletedOrganizationsHandler(
    workers,
    scheduler,
    recover,
    'task.recover-deleted-organizations',
    enabled,
  );
  return { workers, scheduler, recover, handler };
}

describe('RecoverDeletedOrganizationsHandler', () => {
  it('stores the ten-minute schedule and runs the recovery for a system job when enabled', async () => {
    const { workers, scheduler, recover, handler } = recovery(true);

    await handler.onApplicationBootstrap();
    await handler.handle(job(null));

    expect(scheduler.schedule).toHaveBeenCalledWith(
      'task.recover-deleted-organizations',
      '*/10 * * * *',
      { key: 'every-ten-minutes', timeZone: 'UTC' },
    );
    expect(scheduler.unschedule).not.toHaveBeenCalled();
    expect(workers.work).toHaveBeenCalledOnce();
    expect(recover.execute).toHaveBeenCalledOnce();
  });

  it('removes the schedule and does nothing with a queued job when disabled', async () => {
    const { scheduler, recover, handler } = recovery(false);

    await handler.onApplicationBootstrap();
    await handler.handle(job(null));

    expect(scheduler.unschedule).toHaveBeenCalledWith('task.recover-deleted-organizations', {
      key: 'every-ten-minutes',
    });
    expect(scheduler.schedule).not.toHaveBeenCalled();
    expect(recover.execute).not.toHaveBeenCalled();
  });

  it('refuses a job of an organization', async () => {
    const { handler } = recovery(true);

    await expect(handler.handle(job('019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f'))).rejects.toThrow();
  });
});

describe('EraseOrganizationHandler', () => {
  it('erases the lower-cased organization of the job and refuses a system job', async () => {
    const erase = {
      execute: vi.fn().mockResolvedValue({ outcome: 'erased', batches: 2, rows: 700 }),
    };
    const handler = new EraseOrganizationHandler(
      { work: vi.fn() },
      erase,
      'task.erase-organization',
    );

    await handler.handle(job('019A5F3C-8D2E-7C4A-9B1F-3E5D7A9C1B2F'));

    expect(erase.execute).toHaveBeenCalledWith({
      organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
      signal: expect.any(AbortSignal) as AbortSignal,
    });
    await expect(handler.handle(job(null))).rejects.toThrow();
  });
});
