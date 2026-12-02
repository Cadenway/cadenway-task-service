import type { FactoryProvider } from '@nestjs/common';

import { CreateImportedList } from '../../../../application/use-cases/commands/list/create-imported-list/create-imported-list.use-case.js';
import { CreateList } from '../../../../application/use-cases/commands/list/create-list/create-list.use-case.js';

/** Makes ordinary list creation available to the write of an import. */
export const createImportedListProvider: FactoryProvider<CreateImportedList> = {
  provide: CreateImportedList,
  inject: [CreateList],
  useFactory: (create: CreateList): CreateImportedList => new CreateImportedList(create),
};
