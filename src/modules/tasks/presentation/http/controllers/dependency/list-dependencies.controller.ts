import { ListListDependenciesInternalResponse } from '@cadenway/contracts/validators/internal/task-service';
import { InternalAccess } from '@cadenway/nest-common';
import { Controller, Get, Param, Query } from '@nestjs/common';
import type { z } from 'zod';

import { ListListDependencies } from '../../../../application/use-cases/queries/dependency/list-list-dependencies/list-list-dependencies.use-case.js';
import { ListListDependenciesPath } from '../../dto/input/dependency/list-list-dependencies-path.dto.js';
import { ListListDependenciesQuery } from '../../dto/input/dependency/list-list-dependencies-query.dto.js';
import { answerRefusals } from '../../errors/task/task-refusal.problem.js';
import { toCaller } from '../../mappers/caller/caller.mapper.js';
import { toCursor, toPosition } from '../../mappers/page/page-cursor.mapper.js';

/** Exposes the dependency edges of a list to its authorized caller. */
@Controller('internal/v1/lists')
@InternalAccess({ issuers: ['api-gateway'], actors: ['user'], organization: 'required' })
export class ListDependenciesController {
  // #region Constructor
  /** Binds the authorized list dependency query. */
  public constructor(private readonly query: ListListDependencies) {}
  // #endregion

  // #region Methods
  /** Returns a page of edges with a caller- and list-bound cursor. */
  @Get(':listId/dependencies')
  public async list(
    @Param() path: ListListDependenciesPath,
    @Query() query: ListListDependenciesQuery,
  ): Promise<z.output<typeof ListListDependenciesInternalResponse>> {
    const caller = toCaller();
    const listId = path.listId.toLowerCase();
    const scope = { collection: 'list-dependencies', ...caller, listId };
    const page = await answerRefusals(() =>
      this.query.execute({
        ...caller,
        listId,
        after: toPosition(query.cursor, scope),
        limit: query.limit,
      }),
    );
    return ListListDependenciesInternalResponse.parse({
      items: page.items.map(({ id, blockerKey, blockedKey }) => ({ id, blockerKey, blockedKey })),
      nextCursor: toCursor(page.next, scope),
    });
  }
  // #endregion
}
