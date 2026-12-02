/**
 * Whether the import routes are served (`TASK_IMPORTS_ENABLED`, `false` by default): while they
 * are not, every route answers as one the service does not have, and no import exists to reach the
 * jobs, whose workers stay registered so a switch turned off again strands nothing.
 */
export class CheckImportsEnabled {
  // #region Constructor
  /** Binds the switch read from the configuration. */
  public constructor(private readonly enabled: boolean) {}
  // #endregion

  // #region Methods
  /** Whether the routes are served. */
  public execute(): boolean {
    return this.enabled;
  }
  // #endregion
}
