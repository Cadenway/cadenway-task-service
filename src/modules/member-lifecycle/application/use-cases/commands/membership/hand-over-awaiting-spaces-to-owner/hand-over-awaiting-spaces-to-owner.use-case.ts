import type { AwaitingSpaceHandoverBatch } from '../../../../models/clean-up/awaiting-space-handover-batch.model.js';
import type { PrivateSpaceHandover } from '../../../../ports/outbound/spaces/space/private-space-handover.port.js';
import type { HandOverAwaitingSpacesToOwnerInput } from './hand-over-awaiting-spaces-to-owner.input.js';
import type { HandOverAwaitingSpacesToOwnerOutput } from './hand-over-awaiting-spaces-to-owner.output.js';

/**
 * Class HandOverAwaitingSpacesToOwner
 *
 * @description
 * The owner-handover job: gives the spaces awaiting an owner to the owner of the organization,
 * batch after batch, each batch in its own tenant transaction (`HandOverAwaitingSpaces` of
 * spaces, at most 100 spaces). The job is enqueued in the transaction of the event that gave
 * someone the role `owner` (a join, a role change, a transfer of ownership, or the offline rebuild),
 * so that event commits with the copy whatever the handover costs, and a failed or slow batch
 * retries the job, never the event.
 *
 * The owner is resolved when each batch runs, from the copy, and only when it holds exactly one: two
 * transfers delivered out of order can leave two active owners for a while, and handing the spaces
 * to either could give them to the stale one for good. The job then stops without handing anything
 * over (`owner-unknown`); the spaces stay awaiting, seen by nobody, and the event that settles the
 * owner enqueues a handover of its own. A batch that hands over nothing new is idempotent, so a
 * retry starts again from the spaces still awaiting.
 */
export class HandOverAwaitingSpacesToOwner {
  // #region Properties
  /**
   * Property spaces
   *
   * @description
   * The handover of the spaces awaiting an owner, one batch per call.
   *
   * @type {PrivateSpaceHandover}
   * @readonly
   */
  private readonly spaces: PrivateSpaceHandover;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Takes the handover port.
   *
   * @param {PrivateSpaceHandover} spaces - The handover of the spaces awaiting an owner.
   * @constructor
   */
  public constructor(spaces: PrivateSpaceHandover) {
    this.spaces = spaces;
  }
  // #endregion

  // #region Methods
  /**
   * Method execute
   *
   * @description
   * Runs batches until none is left or the owner is unknown. It stops only on an empty batch,
   * never on a short one, and starts no batch once the signal aborted.
   *
   * @param {HandOverAwaitingSpacesToOwnerInput} input - The organization and the signal.
   * @returns {Promise<HandOverAwaitingSpacesToOwnerOutput>} What the attempt did.
   * @throws {Error} When a batch fails (the database, a lock timeout) or the attempt is aborted:
   * the batches before it stay committed and the queue retries the job.
   */
  public async execute(
    input: HandOverAwaitingSpacesToOwnerInput,
  ): Promise<HandOverAwaitingSpacesToOwnerOutput> {
    let spacesHandedOver: number = 0;
    let batches: number = 0;
    for (;;) {
      input.signal?.throwIfAborted();
      const batch: AwaitingSpaceHandoverBatch = await this.spaces.handOverAwaiting(
        input.organizationId,
      );
      if (batch.outcome === 'owner-unknown') {
        return { outcome: 'owner-unknown', spacesHandedOver, batches };
      }
      if (batch.outcome === 'none-left') {
        return { outcome: 'completed', spacesHandedOver, batches };
      }
      spacesHandedOver += batch.handedOver;
      batches += 1;
    }
  }
  // #endregion
}
