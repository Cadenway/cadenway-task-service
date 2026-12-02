import type { OrganizationContentCounts } from '@cadenway/contracts/types/internal/task-service';
import { getOrganizationContext, InternalAccess, ProblemException } from '@cadenway/nest-common';
import { Controller, Get, Header } from '@nestjs/common';

import { GetOrganizationContentCounts } from '../../../../application/use-cases/queries/counts/get-organization-content-counts/get-organization-content-counts.use-case.js';
import { answerOrganizationCounts } from '../../errors/counts/organization-counts.problem.js';

/**
 * Class OrganizationCountsController
 *
 * @description
 * `GET /internal/v1/organizations/current/counts` (`getOrganizationCountsInternal`): the spaces and
 * tasks the deletion of the organization of the token removes, for the deletion impact the API
 * gateway composes. Internal token: issuer `api-gateway`, actor `user`, organization required.
 * Always served: it reads, and the gateway calls it after organization-service confirmed the owner.
 */
@Controller('internal/v1/organizations/current')
@InternalAccess({ issuers: ['api-gateway'], actors: ['user'], organization: 'required' })
export class OrganizationCountsController {
  // #region Constructor
  /** Binds the counts. */
  public constructor(private readonly counts: GetOrganizationContentCounts) {}
  // #endregion

  // #region Methods
  /** Counts for the owner, from the verified context only. */
  @Get('counts')
  @Header('Cache-Control', 'private, no-store')
  public async get(): Promise<OrganizationContentCounts> {
    const context = getOrganizationContext();
    if (context?.actor.type !== 'user' || context.actor.id === null) {
      throw new ProblemException({ status: 403, code: 'auth.actor-not-allowed' });
    }
    if (context.organizationId === null) {
      throw new ProblemException({ status: 403, code: 'auth.organization-required' });
    }
    const organizationId: string = context.organizationId.toLowerCase();
    const actorUserId: string = context.actor.id.toLowerCase();
    const counts = await answerOrganizationCounts(() =>
      this.counts.execute({ organizationId, actorUserId }),
    );
    return { spaces: counts.spaces, tasks: counts.tasks };
  }
  // #endregion
}
