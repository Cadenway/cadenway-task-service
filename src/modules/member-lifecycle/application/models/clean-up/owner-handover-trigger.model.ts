/**
 * Type OwnerHandoverTrigger
 *
 * @description
 * Why an owner-handover job is enqueued, which sets its occurrence:
 *
 * - `membership`: a join or a role change gave a membership the role `owner`; one job per
 *   membership and version, so the offline rebuild imported again enqueues nothing new;
 * - `transfer`: a transfer of ownership; one job per transfer, never deduplicated against a job of
 *   a membership version, so the transfer that settles the owner always schedules a fresh job;
 * - `awaiting`: a clean-up batch marked spaces awaiting an owner; one job per committed batch,
 *   without an occurrence key.
 */
export type OwnerHandoverTrigger =
  | { readonly kind: 'membership'; readonly memberId: string; readonly membershipVersion: number }
  | { readonly kind: 'transfer'; readonly transferId: string }
  | { readonly kind: 'awaiting' };
