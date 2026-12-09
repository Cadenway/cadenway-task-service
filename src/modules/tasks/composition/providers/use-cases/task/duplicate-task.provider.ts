import type { FactoryProvider } from '@nestjs/common';

import type { MemberDirectory } from '../../../../application/ports/outbound/members/membership/member-directory.port.js';
import type { SpaceDirectory } from '../../../../application/ports/outbound/spaces/space/space-directory.port.js';
import type { TasksUnitOfWork } from '../../../../application/ports/outbound/transactions/task/tasks-unit-of-work.port.js';
import { DuplicateTask } from '../../../../application/use-cases/commands/task/duplicate-task/duplicate-task.use-case.js';
import { CatalogTaskTexts } from '../../../../infrastructure/adapters/localization/catalog-task-texts.adapter.js';
import { MEMBER_DIRECTORY } from '../../../tokens/membership/member-directory.token.js';
import { SPACE_DIRECTORY } from '../../../tokens/space/space-directory.token.js';
import { TASKS_UNIT_OF_WORK } from '../../../tokens/task/tasks-unit-of-work.token.js';

/** Binds the standalone task copy to the tenant transaction and the catalog of task texts. */
export const duplicateTaskProvider: FactoryProvider<DuplicateTask> = {
  provide: DuplicateTask,
  inject: [TASKS_UNIT_OF_WORK, MEMBER_DIRECTORY, SPACE_DIRECTORY],
  useFactory: (
    unitOfWork: TasksUnitOfWork,
    members: MemberDirectory,
    spaces: SpaceDirectory,
  ): DuplicateTask => new DuplicateTask(unitOfWork, members, spaces, new CatalogTaskTexts()),
};
