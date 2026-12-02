import type { FactoryProvider } from '@nestjs/common';

import type { MemberDirectory } from '../../../../application/ports/outbound/members/membership/member-directory.port.js';
import type { SpaceDirectory } from '../../../../application/ports/outbound/spaces/space/space-directory.port.js';
import type { TasksUnitOfWork } from '../../../../application/ports/outbound/transactions/task/tasks-unit-of-work.port.js';
import { CreateImportedTasks } from '../../../../application/use-cases/commands/import/create-imported-tasks/create-imported-tasks.use-case.js';
import { MEMBER_DIRECTORY } from '../../../tokens/membership/member-directory.token.js';
import { SPACE_DIRECTORY } from '../../../tokens/space/space-directory.token.js';
import { TASKS_UNIT_OF_WORK } from '../../../tokens/task/tasks-unit-of-work.token.js';

/** Binds the creation of imported tasks to the transaction the import's write opened. */
export const createImportedTasksProvider: FactoryProvider<CreateImportedTasks> = {
  provide: CreateImportedTasks,
  inject: [TASKS_UNIT_OF_WORK, MEMBER_DIRECTORY, SPACE_DIRECTORY],
  useFactory: (
    work: TasksUnitOfWork,
    members: MemberDirectory,
    spaces: SpaceDirectory,
  ): CreateImportedTasks => new CreateImportedTasks(work, members, spaces),
};
