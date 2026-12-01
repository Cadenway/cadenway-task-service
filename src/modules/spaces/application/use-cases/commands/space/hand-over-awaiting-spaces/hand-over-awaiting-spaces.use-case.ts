import type { Space } from '../../../../../domain/aggregates/space/space.aggregate.js';
import { announcesChanges } from '../../../../../domain/policies/list/list-state.policy.js';
import type { SpaceUpdate } from '../../../../../domain/value-objects/space/space-update.value-object.js';
import type { EventActor } from '../../../../models/actor/event-actor.model.js';
import type { SpacesStore } from '../../../../models/transactions/spaces-store.model.js';
import type { MemberDirectory } from '../../../../ports/outbound/members/membership/member-directory.port.js';
import type { SpacesUnitOfWork } from '../../../../ports/outbound/transactions/space/spaces-unit-of-work.port.js';
import { OwnerGrantsRemover } from '../../../../services/access/owner-grants-remover.service.js';
import type { HandOverAwaitingSpacesInput } from './hand-over-awaiting-spaces.input.js';
import type { HandOverAwaitingSpacesOutput } from './hand-over-awaiting-spaces.output.js';

/**
 * Constant HAND_OVER_BATCH_SIZE
 *
 * @description
 * Most spaces one batch locks and hands over, the size of a batch of `HandOverPrivateSpaces`.
 *
 * @type {number}
 */
const HAND_OVER_BATCH_SIZE: number = 100;

/**
 * Constant SYSTEM_ACTOR
 *
 * @description
 * The actor of the handover: task-service itself changes the owner (`Actor` of
 * `asyncapi/task-service.yaml`).
 *
 * @type {EventActor}
 */
const SYSTEM_ACTOR: EventActor = Object.freeze({ type: 'system', id: 'task-service' });

/**
 * Class HandOverAwaitingSpaces
 *
 * @description
 * Gives the owner of the organization the private spaces that await an owner: their owner left the
 * organization while the copy of the memberships did not hold the owner yet, so the removal
 * committed and the spaces were left seen by nobody (decision of the coordinating session for P3a).
 * One bounded batch per call, in its own tenant transaction: the owner-handover job of
 * member-lifecycle, enqueued by the event that gave someone the role `owner`, calls it until
 * `none-left` or `owner-unknown`. The batch first takes the ownership lock of the organization
 * (`lockOwnership`), then reads the owner, then locks and updates the spaces, and holds the lock to
 * its commit: no join, role change, removal or transfer of ownership commits in between, so the
 * owner it hands to is still the owner when the batch commits. It hands over only while the copy
 * holds exactly one owner (`FindOrganizationOwner`); otherwise it answers `owner-unknown` when a
 * space awaits, and `none-left` when none does. Each space passes with `space.updated.v1` (`changed: ['ownerUserId']`, actor
 * `{ type: 'system', id: 'task-service' }`); a grant the owner held on such a space or on one of
 * its lists is removed with its access event, since an owner holds none (`OwnerGrantsRemover`). A
 * deleted space (a tombstone) passes all the same, without `space.updated.v1` until it comes back
 * (`announcesChanges`), its grants removed with their access events. Idempotent: a second run
 * finds nothing awaiting.
 */
export class HandOverAwaitingSpaces {
  // #region Properties
  /**
   * Property unitOfWork
   *
   * @description
   * The tenant transaction of the batch.
   *
   * @type {SpacesUnitOfWork}
   * @readonly
   */
  private readonly unitOfWork: SpacesUnitOfWork;

  /**
   * Property members
   *
   * @description
   * The copy of the memberships, for the owner of the organization.
   *
   * @type {MemberDirectory}
   * @readonly
   */
  private readonly members: MemberDirectory;

  /**
   * Property ownerGrants
   *
   * @description
   * Removes the grants of the owner of the organization on the spaces handed over to them.
   *
   * @type {OwnerGrantsRemover}
   * @readonly
   */
  private readonly ownerGrants: OwnerGrantsRemover;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Takes the unit of work and the copy of the memberships.
   *
   * @param {SpacesUnitOfWork} unitOfWork - The tenant transaction of the batch.
   * @param {MemberDirectory} members - The copy of the memberships.
   * @constructor
   */
  public constructor(unitOfWork: SpacesUnitOfWork, members: MemberDirectory) {
    this.unitOfWork = unitOfWork;
    this.members = members;
    this.ownerGrants = new OwnerGrantsRemover();
  }
  // #endregion

  // #region Methods
  /**
   * Method execute
   *
   * @description
   * Hands at most 100 spaces awaiting an owner over to the owner of the organization, the oldest
   * first.
   *
   * @param {HandOverAwaitingSpacesInput} input - The organization.
   * @returns {Promise<HandOverAwaitingSpacesOutput>} What the batch did.
   */
  public async execute(input: HandOverAwaitingSpacesInput): Promise<HandOverAwaitingSpacesOutput> {
    return this.unitOfWork.run(
      async (store: SpacesStore): Promise<HandOverAwaitingSpacesOutput> => {
        await this.members.lockOwnership(input.organizationId);
        const ownerUserId: string | null = await this.members.ownerOf(input.organizationId);
        const spaces: Space[] = await store.spaces.lockAwaitingOwner(
          input.organizationId,
          ownerUserId === null ? 1 : HAND_OVER_BATCH_SIZE,
        );
        if (spaces.length === 0) {
          return { outcome: 'none-left' };
        }
        if (ownerUserId === null) {
          return { outcome: 'owner-unknown' };
        }
        const handed: { readonly space: Space; readonly formerOwnerUserId: string }[] = [];
        for (const stored of spaces) {
          const { space, changed }: SpaceUpdate = stored.handOver(ownerUserId);
          await store.spaces.update(space);
          if (changed.length > 0) {
            // A tombstone changes owner all the same, without its content event until it comes back.
            if (announcesChanges('content', space.snapshot)) {
              await store.events.spaceUpdated(space, changed, SYSTEM_ACTOR);
            }
            handed.push({ space, formerOwnerUserId: stored.snapshot.ownerUserId });
          }
        }
        await this.ownerGrants.remove(store, ownerUserId, handed, SYSTEM_ACTOR);
        return { outcome: 'handed-over', handedOver: spaces.length };
      },
    );
  }
  // #endregion
}
