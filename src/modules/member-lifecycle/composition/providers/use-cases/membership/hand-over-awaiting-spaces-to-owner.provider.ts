import type { FactoryProvider } from '@nestjs/common';

import type { PrivateSpaceHandover } from '../../../../application/ports/outbound/spaces/space/private-space-handover.port.js';
import { HandOverAwaitingSpacesToOwner } from '../../../../application/use-cases/commands/membership/hand-over-awaiting-spaces-to-owner/hand-over-awaiting-spaces-to-owner.use-case.js';
import { PRIVATE_SPACE_HANDOVER } from '../../../tokens/space/private-space-handover.token.js';

/**
 * Constant handOverAwaitingSpacesToOwnerProvider
 *
 * @description
 * Builds the use case of the owner-handover job on the handover of the spaces awaiting an owner,
 * one tenant transaction per batch.
 *
 * @type {FactoryProvider<HandOverAwaitingSpacesToOwner>}
 */
export const handOverAwaitingSpacesToOwnerProvider: FactoryProvider<HandOverAwaitingSpacesToOwner> =
  {
    provide: HandOverAwaitingSpacesToOwner,
    inject: [PRIVATE_SPACE_HANDOVER],
    useFactory: (spaces: PrivateSpaceHandover): HandOverAwaitingSpacesToOwner =>
      new HandOverAwaitingSpacesToOwner(spaces),
  };
