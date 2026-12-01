/**
 * Interface HandOverAwaitingSpacesToOwnerOutput
 *
 * @description
 * What an owner-handover job did, for its log line.
 */
export interface HandOverAwaitingSpacesToOwnerOutput {
  // #region Properties
  /**
   * Property outcome
   *
   * @description
   * `completed` once no space awaits an owner; `owner-unknown` when the copy did not hold exactly
   * one owner, so the spaces left keep awaiting until the event that settles it.
   *
   * @type {'completed' | 'owner-unknown'}
   * @readonly
   */
  readonly outcome: 'completed' | 'owner-unknown';

  /**
   * Property spacesHandedOver
   *
   * @description
   * Spaces handed over to the owner by this attempt.
   *
   * @type {number}
   * @readonly
   */
  readonly spacesHandedOver: number;

  /**
   * Property batches
   *
   * @description
   * Batches committed by this attempt that handed something over.
   *
   * @type {number}
   * @readonly
   */
  readonly batches: number;
  // #endregion
}
