import { DomainError } from './domain.error.js';

/**
 * A transition the lifecycle of an import refuses (`ImportStatus` of
 * `openapi/public/imports.yaml`): the reason names the published conflict, and `status` the
 * state the import is in.
 */
export class ImportStateError extends DomainError {
  // #region Constructor
  /** Names the refusal and the current state. */
  public constructor(
    public readonly reason:
      | 'not-ready'
      | 'already-started'
      | 'ended'
      | 'not-cancellable'
      | 'report-unavailable'
      | 'invalid-state',
    public readonly status: string,
  ) {
    super(`The import refused the transition (${reason}) in the state ${status}.`);
  }
  // #endregion
}
