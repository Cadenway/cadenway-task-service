import { JobWorkerRegistry } from '@cadenway/nest-jobs/runtime';
import type { FactoryProvider } from '@nestjs/common';

import { CLEAN_UP_REMOVED_MEMBER_QUEUE } from '../../../../../../config/job-queues.js';
import { CleanUpRemovedMember } from '../../../../application/use-cases/commands/membership/clean-up-removed-member/clean-up-removed-member.use-case.js';
import { HandOverAwaitingSpacesToOwner } from '../../../../application/use-cases/commands/membership/hand-over-awaiting-spaces-to-owner/hand-over-awaiting-spaces-to-owner.use-case.js';
import { CleanUpRemovedMemberHandler } from '../../../../presentation/jobs/handlers/member-clean-up/clean-up-removed-member.handler.js';

/**
 * Constant cleanUpRemovedMemberHandlerProvider
 *
 * @description
 * Builds the worker of `task.clean-up-removed-member` on the job registry of the kit, the clean-up
 * of a removed member and the owner handover of the spaces awaiting an owner, the two kinds of job
 * the queue carries.
 *
 * @type {FactoryProvider<CleanUpRemovedMemberHandler>}
 */
export const cleanUpRemovedMemberHandlerProvider: FactoryProvider<CleanUpRemovedMemberHandler> = {
  provide: CleanUpRemovedMemberHandler,
  inject: [JobWorkerRegistry, CleanUpRemovedMember, HandOverAwaitingSpacesToOwner],
  useFactory: (
    workers: JobWorkerRegistry,
    cleanUpRemovedMember: CleanUpRemovedMember,
    handOverAwaitingSpacesToOwner: HandOverAwaitingSpacesToOwner,
  ): CleanUpRemovedMemberHandler =>
    new CleanUpRemovedMemberHandler(
      workers,
      cleanUpRemovedMember,
      CLEAN_UP_REMOVED_MEMBER_QUEUE,
      handOverAwaitingSpacesToOwner,
    ),
};
