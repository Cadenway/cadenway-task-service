import { eventSchemas } from '@cadenway/contracts/events/organization-service';
import type { OrganizationOwnershipTransferredV1 } from '@cadenway/contracts/events/organization-service';
import type { EventConsumers, EventRedelivery } from '@cadenway/nest-messaging';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { ApplyOwnershipTransferInput } from '../../../../application/use-cases/commands/membership/apply-ownership-transfer/apply-ownership-transfer.input.js';
import type { ApplyOwnershipTransfer } from '../../../../application/use-cases/commands/membership/apply-ownership-transfer/apply-ownership-transfer.use-case.js';

/**
 * Function toTransfer
 *
 * @description
 * Maps an `organization.ownership-transferred.v1`, validated against its AsyncAPI schema by the
 * consumer of the kit, to the input of the use case. The ids are lower-cased, as the member event
 * handler does: the schema accepts a UUID in either case, and the copy of the memberships stores
 * them in lower case.
 *
 * @param {OrganizationOwnershipTransferredV1} payload - The payload.
 * @returns {ApplyOwnershipTransferInput} The transfer to apply.
 */
function toTransfer(payload: OrganizationOwnershipTransferredV1): ApplyOwnershipTransferInput {
  return {
    organizationId: payload.organizationId.toLowerCase(),
    transferId: payload.transferId.toLowerCase(),
    newOwner: {
      memberId: payload.newOwner.memberId.toLowerCase(),
      userId: payload.newOwner.userId.toLowerCase(),
      membershipVersion: payload.newOwner.membershipVersion,
    },
    previousOwner: {
      memberId: payload.previousOwner.memberId.toLowerCase(),
      userId: payload.previousOwner.userId.toLowerCase(),
      membershipVersion: payload.previousOwner.membershipVersion,
    },
    occurredAt: new Date(payload.occurredAt),
  };
}

/**
 * Class OwnershipTransferredHandler
 *
 * @description
 * Subscribes the member lifecycle to `organization.ownership-transferred.v1`
 * (`asyncapi/organization-service.yaml`), one durable consumer of `EVENTS`,
 * `task-service__project-ownership-transferred`, filtered on its subject. The handler name is the
 * one the NATS grants of the `task` user allow (cadenway-ops): the broker refuses any other at
 * start-up, so it must not change.
 *
 * The consumer keeps the default `deliverPolicy: 'all'`, as the three member event consumers do:
 * a transfer changes two memberships of the copy, which reads the whole history. Reading again is
 * harmless: the copy orders each change by the version of its membership, and the deduplicator of
 * the kit applies each event id once, in the tenant transaction of the organization of its
 * envelope, which `ApplyOwnershipTransfer` joins. A failure is retried on the schedule of the
 * member event consumers (about 25 h 43 min, `memberEventsRedeliveryProvider`): a transfer given
 * up would leave the previous owner with the rights of an owner. Built by
 * `ownershipTransferredHandlerProvider`.
 */
export class OwnershipTransferredHandler implements OnApplicationBootstrap {
  // #region Properties
  /**
   * Property consumers
   *
   * @description
   * The durable consumers of the kit.
   *
   * @type {EventConsumers}
   * @readonly
   */
  private readonly consumers: EventConsumers;

  /**
   * Property applyOwnershipTransfer
   *
   * @description
   * Use case that applies the transfer to the copy of the memberships.
   *
   * @type {ApplyOwnershipTransfer}
   * @readonly
   */
  private readonly applyOwnershipTransfer: ApplyOwnershipTransfer;

  /**
   * Property redelivery
   *
   * @description
   * Redelivery schedule of the consumer, the one of the member event consumers.
   *
   * @type {EventRedelivery}
   * @readonly
   */
  private readonly redelivery: EventRedelivery;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Takes the consumers of the kit, the use case and the redelivery schedule, provided by
   * `MemberLifecycleModule`.
   *
   * @param {EventConsumers} consumers - The durable consumers of the kit.
   * @param {ApplyOwnershipTransfer} applyOwnershipTransfer - Use case of the transfer.
   * @param {EventRedelivery} redelivery - Redelivery schedule of the consumer.
   * @constructor
   */
  public constructor(
    consumers: EventConsumers,
    applyOwnershipTransfer: ApplyOwnershipTransfer,
    redelivery: EventRedelivery,
  ) {
    this.consumers = consumers;
    this.applyOwnershipTransfer = applyOwnershipTransfer;
    this.redelivery = redelivery;
  }
  // #endregion

  // #region Methods
  /**
   * Method onApplicationBootstrap
   *
   * @description
   * Registers the subscription once the application has bootstrapped, with the redelivery
   * schedule.
   *
   * @returns {Promise<void>} Resolves once the consumer is bound.
   * @throws {Error} When the kit refuses the schedule or the broker refuses the consumer (a missing
   * grant): the start-up fails.
   */
  public async onApplicationBootstrap(): Promise<void> {
    await this.consumers.subscribe({
      handler: 'project-ownership-transferred',
      schemas: eventSchemas,
      event: 'organization.ownership-transferred.v1',
      redelivery: this.redelivery,
      handle: (payload: OrganizationOwnershipTransferredV1): Promise<void> =>
        this.applyOwnershipTransfer.execute(toTransfer(payload)),
    });
  }
  // #endregion
}
