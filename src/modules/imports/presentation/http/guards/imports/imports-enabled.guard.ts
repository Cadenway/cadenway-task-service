import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Injectable, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';

import { CheckImportsEnabled } from '../../../../application/use-cases/queries/imports/check-imports-enabled/check-imports-enabled.use-case.js';

/**
 * Answers every import route as one the service does not have (`404 http.not-found`, detail
 * `Cannot <METHOD> <url>`) while `TASK_IMPORTS_ENABLED` is off, as the release before, which has no
 * such route, does.
 */
@Injectable()
export class ImportsEnabledGuard implements CanActivate {
  // #region Constructor
  /** Binds the switch. */
  public constructor(private readonly enabled: CheckImportsEnabled) {}
  // #endregion

  // #region Methods
  /** Lets the request through only while the switch is on. */
  public canActivate(context: ExecutionContext): boolean {
    if (this.enabled.execute()) return true;
    const request = context.switchToHttp().getRequest<Request>();
    throw new NotFoundException(`Cannot ${request.method} ${request.originalUrl}`);
  }
  // #endregion
}
