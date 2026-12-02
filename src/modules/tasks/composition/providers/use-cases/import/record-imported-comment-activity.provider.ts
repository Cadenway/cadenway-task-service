import type { FactoryProvider } from '@nestjs/common';

import type { TasksUnitOfWork } from '../../../../application/ports/outbound/transactions/task/tasks-unit-of-work.port.js';
import { RecordImportedCommentActivity } from '../../../../application/use-cases/commands/import/record-imported-comment-activity/record-imported-comment-activity.use-case.js';
import { TASKS_UNIT_OF_WORK } from '../../../tokens/task/tasks-unit-of-work.token.js';

/** Binds the activity of imported comments to the transaction the import's write opened. */
export const recordImportedCommentActivityProvider: FactoryProvider<RecordImportedCommentActivity> =
  {
    provide: RecordImportedCommentActivity,
    inject: [TASKS_UNIT_OF_WORK],
    useFactory: (work: TasksUnitOfWork): RecordImportedCommentActivity =>
      new RecordImportedCommentActivity(work),
  };
