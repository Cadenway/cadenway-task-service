/**
 * Type AwaitingSpaceHandoverBatch
 *
 * @description
 * What one batch of the handover of the spaces awaiting an owner did, as the owner-handover job
 * reads it:
 *
 * - `owner-unknown`: the copy of the memberships does not hold exactly one owner (none yet, or two
 *   while transfers of ownership converge); nothing changed and the job stops: the event that
 *   settles the owner enqueues its own handover;
 * - `none-left`: no space awaits an owner;
 * - `handed-over`: the batch gave `handedOver` spaces to the owner; the job asks for the next one.
 */
export type AwaitingSpaceHandoverBatch =
  | { readonly outcome: 'owner-unknown' }
  | { readonly outcome: 'none-left' }
  | { readonly outcome: 'handed-over'; readonly handedOver: number };
