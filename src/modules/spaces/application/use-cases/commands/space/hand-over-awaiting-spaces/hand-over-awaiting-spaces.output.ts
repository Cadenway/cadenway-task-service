/**
 * Type HandOverAwaitingSpacesOutput
 *
 * @description
 * What one batch of the handover of the spaces awaiting an owner did:
 *
 * - `owner-unknown`: the copy of the memberships does not hold exactly one owner of the
 *   organization (none yet, or two while it converges); nothing changed, and the spaces keep
 *   awaiting, seen by nobody, until the event that settles the owner enqueues its own handover;
 * - `none-left`: no space of the organization awaits an owner; the handover is over;
 * - `handed-over`: the batch passed `handedOver` spaces to the owner. They left the filter of the
 *   batch: the caller asks again until `none-left`.
 */
export type HandOverAwaitingSpacesOutput =
  | { readonly outcome: 'owner-unknown' }
  | { readonly outcome: 'none-left' }
  | { readonly outcome: 'handed-over'; readonly handedOver: number };
