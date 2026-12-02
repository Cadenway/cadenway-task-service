import { ProblemException } from '@cadenway/nest-common';

import { ImportRefusal } from '../../../../application/models/imports/import-refusal.model.js';

/**
 * Runs an import route and maps its refusals to the problems of the contract
 * (`openapi/internal/task-service.yaml`, "imports"); any other error passes through.
 */
export async function answerImports<TResult>(work: () => Promise<TResult>): Promise<TResult> {
  try {
    return await work();
  } catch (error: unknown) {
    if (!(error instanceof ImportRefusal)) throw error;
    throw problemOf(error);
  }
}

/** The problem of one refusal. */
function problemOf({ refusal }: ImportRefusal): ProblemException {
  switch (refusal.reason) {
    case 'organization-not-found':
      return new ProblemException({ status: 404, code: 'organization.not-found' });
    case 'role-forbidden':
      return new ProblemException({ status: 403, code: 'organization.role-forbidden' });
    case 'space-not-found':
      return new ProblemException({ status: 404, code: 'space.not-found' });
    case 'role-insufficient':
      return new ProblemException({
        status: 403,
        code: 'access.role-insufficient',
        details: { role: refusal.role, requiredRole: 'edit' },
      });
    case 'upload-not-found':
      return new ProblemException({ status: 404, code: 'import.upload-not-found' });
    case 'upload-used':
      return new ProblemException({ status: 409, code: 'import.upload-used' });
    case 'upload-limit-reached':
      return new ProblemException({ status: 409, code: 'import.upload-limit-reached' });
    case 'already-active':
      return new ProblemException({
        status: 409,
        code: 'import.already-active',
        details: { importId: refusal.importId },
      });
    case 'import-not-found':
      return new ProblemException({ status: 404, code: 'import.not-found' });
    case 'version-mismatch':
      return new ProblemException({
        status: 412,
        code: 'request.version-mismatch',
        details: { version: refusal.version },
      });
    case 'mapping-invalid':
      return new ProblemException({
        status: 422,
        code: 'import.mapping-invalid',
        details: { issues: refusal.issues.map((issue) => ({ in: 'body', ...issue })) },
      });
    case 'member-invalid':
      return new ProblemException({
        status: 422,
        code: 'import.member-invalid',
        details: { userIds: [...refusal.userIds] },
      });
    case 'status-hidden':
      return new ProblemException({
        status: 422,
        code: 'import.status-hidden',
        details: { statuses: [...refusal.statuses], values: [...refusal.values] },
      });
    case 'file-too-large':
      return new ProblemException({ status: 422, code: 'import.file-too-large' });
    case 'file-type-unsupported':
      return new ProblemException({ status: 422, code: 'import.file-type-unsupported' });
    case 'not-ready':
      return new ProblemException({ status: 409, code: 'import.not-ready' });
    case 'already-started':
      return new ProblemException({ status: 409, code: 'import.already-started' });
    case 'ended':
    case 'not-cancellable':
    case 'report-unavailable':
      return new ProblemException({
        status: 409,
        code: `import.${refusal.reason}`,
        details: { status: refusal.status },
      });
  }
}
