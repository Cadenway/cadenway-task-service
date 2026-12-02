import { ProblemException } from '@cadenway/nest-common';
import { describe, expect, it } from 'vitest';

import { ImportRefusal } from '../../../../application/models/imports/import-refusal.model.js';
import { answerImports } from './imports.problem.js';

async function problem(refusal: ConstructorParameters<typeof ImportRefusal>[0]): Promise<unknown> {
  try {
    await answerImports(() => Promise.reject(new ImportRefusal(refusal)));
  } catch (error: unknown) {
    if (error instanceof ProblemException) return error.getResponse();
    throw error;
  }
  throw new Error('Expected a problem');
}

describe('answerImports: the published problems of the import refusals', () => {
  it.each([
    [{ reason: 'organization-not-found' }, 404, 'organization.not-found'],
    [{ reason: 'role-forbidden' }, 403, 'organization.role-forbidden'],
    [{ reason: 'space-not-found' }, 404, 'space.not-found'],
    [{ reason: 'upload-not-found' }, 404, 'import.upload-not-found'],
    [{ reason: 'upload-used' }, 409, 'import.upload-used'],
    [{ reason: 'upload-limit-reached' }, 409, 'import.upload-limit-reached'],
    [{ reason: 'import-not-found' }, 404, 'import.not-found'],
    [{ reason: 'file-too-large' }, 422, 'import.file-too-large'],
    [{ reason: 'file-type-unsupported' }, 422, 'import.file-type-unsupported'],
    [{ reason: 'not-ready', status: 'analyzing' }, 409, 'import.not-ready'],
    [{ reason: 'already-started', status: 'queued' }, 409, 'import.already-started'],
  ] as const)('maps %j to %i %s', async (refusal, status, code) => {
    await expect(problem(refusal)).resolves.toMatchObject({ status, code });
  });

  it('carries the details the contract names', async () => {
    await expect(problem({ reason: 'role-insufficient', role: 'view' })).resolves.toMatchObject({
      status: 403,
      code: 'access.role-insufficient',
      details: { role: 'view', requiredRole: 'edit' },
    });
    await expect(problem({ reason: 'already-active', importId: 'i' })).resolves.toMatchObject({
      details: { importId: 'i' },
    });
    await expect(problem({ reason: 'ended', status: 'failed' })).resolves.toMatchObject({
      status: 409,
      code: 'import.ended',
      details: { status: 'failed' },
    });
    await expect(problem({ reason: 'version-mismatch', version: 3 })).resolves.toMatchObject({
      status: 412,
      code: 'request.version-mismatch',
      details: { version: 3 },
    });
    await expect(
      problem({
        reason: 'mapping-invalid',
        issues: [{ path: '/columnMapping', code: 'name-required', message: 'm' }],
      }),
    ).resolves.toMatchObject({
      status: 422,
      details: { issues: [{ in: 'body', path: '/columnMapping', code: 'name-required' }] },
    });
    await expect(problem({ reason: 'member-invalid', userIds: ['u'] })).resolves.toMatchObject({
      code: 'import.member-invalid',
      details: { userIds: ['u'] },
    });
    await expect(
      problem({ reason: 'status-hidden', statuses: ['blocked'], values: ['Bloqué'] }),
    ).resolves.toMatchObject({
      code: 'import.status-hidden',
      details: { statuses: ['blocked'], values: ['Bloqué'] },
    });
  });

  it('lets other errors through', async () => {
    await expect(answerImports(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
  });
});
