import { Idempotent } from '@cadenway/nest-common/database';
import { Module } from '@nestjs/common';

import { OrganizationMembersModule } from '../organization-members/organization-members.module.js';
import { SpacesModule } from '../spaces/spaces.module.js';
import { TaskCommentsModule } from '../task-comments/task-comments.module.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { importsAdapterProviders } from './composition/providers/adapters/imports/imports-adapters.provider.js';
import { importsUseCaseProviders } from './composition/providers/use-cases/imports/imports.provider.js';
import { ImportsController } from './presentation/http/controllers/imports/imports.controller.js';
import { ImportReplayAccessGuard } from './presentation/http/guards/imports/import-replay-access.guard.js';
import { ImportsEnabledGuard } from './presentation/http/guards/imports/imports-enabled.guard.js';

/**
 * Applies the kit's idempotency metadata to a creation handler (`@Idempotent()` of
 * `@cadenway/nest-common/database`, which the strict layout keeps out of `presentation/`).
 */
function markIdempotent(method: 'reserve' | 'create'): void {
  const descriptor = Object.getOwnPropertyDescriptor(ImportsController.prototype, method);
  if (descriptor === undefined) throw new Error(`The import handler ${method} is missing.`);
  Idempotent()(ImportsController.prototype, method, descriptor);
}
markIdempotent('reserve');
markIdempotent('create');

/**
 * Class ImportsModule
 *
 * @description
 * Composition root of the imports of Trello, Jira and CSV exports (`openapi/public/imports.yaml`):
 * the internal routes behind `TASK_IMPORTS_ENABLED`, the reservations, imports and reports in one
 * tenant unit of work with the jobs of the analysis, the run and the deletion of the file, and the
 * writes of a run through the public operations of the spaces, tasks and task-comments modules,
 * which join its transaction. Storage is reached as task-service's system actor.
 */
@Module({
  imports: [OrganizationMembersModule, SpacesModule, TasksModule, TaskCommentsModule],
  controllers: [ImportsController],
  providers: [
    ImportsEnabledGuard,
    ImportReplayAccessGuard,
    ...importsAdapterProviders,
    ...importsUseCaseProviders,
  ],
})
export class ImportsModule {}
