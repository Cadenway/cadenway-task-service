/**
 * Class OwnerUnresolvedError
 *
 * @description
 * An owner-handover job found spaces awaiting an owner while the copy of the memberships does not
 * hold exactly one owner (none yet, or two while transfers of ownership converge). Thrown so the
 * queue retries the job on its schedule (8 retries with backoff from 10 s, capped at 30 min) rather
 * than completing it: the copy is expected to converge. Once the retries run out, the job becomes a
 * dead letter, and the next event that settles the owner, or the next clean-up batch that marks a
 * space awaiting one, enqueues a fresh job. The message carries no identifier.
 */
export class OwnerUnresolvedError extends Error {
  // #region Properties
  /**
   * Property spacesHandedOver
   *
   * @description
   * Spaces this attempt handed over before it found the owner unresolved.
   *
   * @type {number}
   * @readonly
   */
  public readonly spacesHandedOver: number;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Builds the error of an attempt.
   *
   * @param {number} spacesHandedOver - Spaces this attempt handed over first.
   * @constructor
   */
  public constructor(spacesHandedOver: number) {
    super(
      `Spaces await an owner while the organization has no single owner yet; ${String(spacesHandedOver)} handed over by this attempt.`,
    );
    this.name = 'OwnerUnresolvedError';
    this.spacesHandedOver = spacesHandedOver;
  }
  // #endregion
}
