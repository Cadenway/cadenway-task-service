/**
 * Interface HandOverAwaitingSpacesToOwnerOutput
 *
 * @description
 * What a completed owner-handover job did, for its log line.
 */
export interface HandOverAwaitingSpacesToOwnerOutput {
  // #region Properties
  /**
   * Property outcome
   *
   * @description
   * `completed`: no space awaits an owner any more.
   *
   * @type {'completed'}
   * @readonly
   */
  readonly outcome: 'completed';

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
