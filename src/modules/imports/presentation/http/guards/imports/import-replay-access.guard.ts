import { principalOf, ProblemException, runWithOrganizationContext } from '@cadenway/nest-common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { CheckImportAccess } from '../../../../application/use-cases/queries/imports/check-import-access/check-import-access.use-case.js';
import { answerImports } from '../../errors/imports/imports.problem.js';
import { importActor } from '../../mappers/imports/import-actor.mapper.js';

/**
 * Checks the verified person in the membership copy before the `Idempotency-Key` interceptor can
 * replay a stored reservation or creation: someone who left the organization or became a guest
 * reads no stored answer.
 */
@Injectable()
export class ImportReplayAccessGuard implements CanActivate {
  // #region Constructor
  /** Binds the access check. */
  public constructor(private readonly access: CheckImportAccess) {}
  // #endregion

  // #region Methods
  /** Checks the person when the request carries an idempotency key. */
  public async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    if (request.headers['idempotency-key'] === undefined) return true;
    const principal = principalOf(request);
    if (principal === undefined) {
      throw new ProblemException({ status: 403, code: 'auth.actor-not-allowed' });
    }
    await runWithOrganizationContext(principal, () =>
      answerImports(() => this.access.execute(importActor())),
    );
    return true;
  }
  // #endregion
}
