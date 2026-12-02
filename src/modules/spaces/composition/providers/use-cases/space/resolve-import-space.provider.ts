import type { FactoryProvider } from '@nestjs/common';

import type { SpacesUnitOfWork } from '../../../../application/ports/outbound/transactions/space/spaces-unit-of-work.port.js';
import { ResolveImportSpace } from '../../../../application/use-cases/queries/space/resolve-import-space/resolve-import-space.use-case.js';
import { SPACES_UNIT_OF_WORK } from '../../../tokens/space/spaces-unit-of-work.token.js';

/** Binds the target space resolution of an import to the module's transaction. */
export const resolveImportSpaceProvider: FactoryProvider<ResolveImportSpace> = {
  provide: ResolveImportSpace,
  inject: [SPACES_UNIT_OF_WORK],
  useFactory: (work: SpacesUnitOfWork): ResolveImportSpace => new ResolveImportSpace(work),
};
