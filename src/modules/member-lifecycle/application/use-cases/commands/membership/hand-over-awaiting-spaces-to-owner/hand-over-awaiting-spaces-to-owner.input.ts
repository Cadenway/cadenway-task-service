/**
 * Interface HandOverAwaitingSpacesToOwnerInput
 *
 * @description
 * One owner-handover job: the organization of its envelope, lower-cased by the job handler, and
 * the signal of its attempt.
 */
export interface HandOverAwaitingSpacesToOwnerInput {
  // #region Properties
  /**
   * Property organizationId
   *
   * @description
   * Organization whose spaces await an owner, in lower case.
   *
   * @type {string}
   * @readonly
   */
  readonly organizationId: string;

  /**
   * Property signal
   *
   * @description
   * Aborted when the attempt expires or the runtime shuts down: no batch starts after it.
   *
   * @type {AbortSignal | undefined}
   * @readonly
   */
  readonly signal?: AbortSignal;
  // #endregion
}
