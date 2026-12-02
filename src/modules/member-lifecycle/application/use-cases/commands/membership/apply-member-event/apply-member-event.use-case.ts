import type { MemberEventStore } from '../../../../models/transactions/member-event-store.model.js';
import type { MembershipCopy } from '../../../../ports/outbound/members/membership/membership-copy.port.js';
import type { DeletedOrganizations } from '../../../../ports/outbound/organizations/deletion/deleted-organizations.port.js';
import type { MemberEventUnitOfWork } from '../../../../ports/outbound/transactions/membership/member-event-unit-of-work.port.js';
import type { ApplyMemberEventInput } from './apply-member-event.input.js';
import type { ApplyMemberEventOutput } from './apply-member-event.output.js';

/**
 * Class ApplyMemberEvent
 *
 * @description
 * Applies a member event of organization-service to every module of this service it concerns:
 * the copy of the memberships for the three events, then, for `member.removed.v1`, the enqueuing
 * of the job that cleans up after the former member ("Members" of
 * `openapi/internal/task-service.yaml`): `CleanUpRemovedMember` hands their private spaces over
 * and unassigns them from their tasks afterwards, in batches; for a join or a role change that
 * gives the role `owner`, the enqueuing of the owner-handover job, which gives the spaces awaiting
 * an owner to the owner afterwards, in batches.
 *
 * It owns its tenant transaction through `MemberEventUnitOfWork`, which joins the one the
 * deduplicator of the kit opened for the organization of the event, as the ports do. The copy, the
 * job and the processed event id commit together, or none does and the kit redelivers the event.
 * The event touches no space and no task and appends no outbox row, so its cost does not grow with
 * what the organization holds (decision revised again by the coordinating session in PR 2 of P3a),
 * and an organization id the envelope spells in upper case commits like any other: the kit opens
 * the transaction with the raw spelling, which the outbox writer would refuse for an event appended
 * with the lower-case id. Every effect is idempotent (each job has one occurrence per membership
 * and version), so a redelivery the deduplicator did not catch is harmless. The offline rebuild
 * runs the same code: it enqueues the same jobs, which run once the service starts.
 */
export class ApplyMemberEvent {
  // #region Properties
  /**
   * Property unitOfWork
   *
   * @description
   * The tenant transaction of the event, joined to the one of the deduplicator.
   *
   * @type {MemberEventUnitOfWork}
   * @readonly
   */
  private readonly unitOfWork: MemberEventUnitOfWork;

  /**
   * Property memberships
   *
   * @description
   * The copy of the memberships.
   *
   * @type {MembershipCopy}
   * @readonly
   */
  private readonly memberships: MembershipCopy;

  /**
   * Property organizations
   *
   * @description
   * The tombstones of the organizations deleted for good, whose events are dropped.
   *
   * @type {DeletedOrganizations}
   * @readonly
   */
  private readonly organizations: DeletedOrganizations;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Takes the unit of work and the copy of the memberships.
   *
   * @param {MemberEventUnitOfWork} unitOfWork - The tenant transaction of the event.
   * @param {MembershipCopy} memberships - The copy of the memberships.
   * @param {DeletedOrganizations} organizations - The tombstones of the deleted organizations.
   * @constructor
   */
  public constructor(
    unitOfWork: MemberEventUnitOfWork,
    memberships: MembershipCopy,
    organizations: DeletedOrganizations,
  ) {
    this.unitOfWork = unitOfWork;
    this.memberships = memberships;
    this.organizations = organizations;
  }
  // #endregion

  // #region Methods
  /**
   * Method execute
   *
   * @description
   * Drops the event of an organization deleted for good (its tombstone exists), changing nothing.
   * Otherwise applies the event to the copy, then:
   *
   * - for a removal, enqueues the clean-up job of the former member, once per membership and
   *   version; the job runs after the commit. The removal always commits;
   * - for a join or a role change that gives the role `owner`, enqueues the owner-handover job,
   *   once per membership and version; the job runs after the commit.
   *
   * The copy comes first, so the jobs read it after the event. A join or a role change to another
   * role enqueues nothing: a member who becomes a guest keeps the tasks they hold.
   *
   * @param {ApplyMemberEventInput} input - The member event.
   * @returns {Promise<ApplyMemberEventOutput>} Whether a clean-up job was enqueued.
   * @throws {Error} When the copy or the enqueuing fails (the database, a lock timeout): the
   * transaction rolls back and the kit redelivers the event on the schedule of the module.
   */
  public async execute(input: ApplyMemberEventInput): Promise<ApplyMemberEventOutput> {
    return this.unitOfWork.run(async (store: MemberEventStore): Promise<ApplyMemberEventOutput> => {
      if (await this.organizations.isDeleted(input.organizationId)) {
        return { cleanUpEnqueued: false };
      }
      await this.memberships.apply(input);
      if (input.kind === 'removed') {
        return {
          cleanUpEnqueued: await store.cleanUps.enqueue(
            input.userId,
            input.memberId,
            input.version,
          ),
        };
      }
      if (input.role === 'owner') {
        await store.cleanUps.enqueueOwnerHandover({
          kind: 'membership',
          memberId: input.memberId,
          membershipVersion: input.version,
        });
      }
      return { cleanUpEnqueued: false };
    });
  }
  // #endregion
}
