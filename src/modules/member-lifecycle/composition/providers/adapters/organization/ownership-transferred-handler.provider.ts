import { EventConsumers } from '@cadenway/nest-messaging';
import type { EventRedelivery } from '@cadenway/nest-messaging';
import type { FactoryProvider } from '@nestjs/common';

import { ApplyOwnershipTransfer } from '../../../../application/use-cases/commands/membership/apply-ownership-transfer/apply-ownership-transfer.use-case.js';
import { OwnershipTransferredHandler } from '../../../../presentation/messaging/handlers/organization/ownership-transferred.handler.js';
import { MEMBER_EVENTS_REDELIVERY } from '../../../tokens/membership/member-events-redelivery.token.js';

/**
 * Constant ownershipTransferredHandlerProvider
 *
 * @description
 * Builds the handler of `organization.ownership-transferred.v1` on the durable consumers of the
 * kit, the use case of the transfer and the redelivery schedule of the member event consumers,
 * bound to `MEMBER_EVENTS_REDELIVERY`.
 *
 * @type {FactoryProvider<OwnershipTransferredHandler>}
 */
export const ownershipTransferredHandlerProvider: FactoryProvider<OwnershipTransferredHandler> = {
  provide: OwnershipTransferredHandler,
  inject: [EventConsumers, ApplyOwnershipTransfer, MEMBER_EVENTS_REDELIVERY],
  useFactory: (
    consumers: EventConsumers,
    applyOwnershipTransfer: ApplyOwnershipTransfer,
    redelivery: EventRedelivery,
  ): OwnershipTransferredHandler =>
    new OwnershipTransferredHandler(consumers, applyOwnershipTransfer, redelivery),
};
