import { TaskRefusal } from '../../../../models/task/task-refusal.model.js';
import type { MemberDirectory } from '../../../../ports/outbound/members/membership/member-directory.port.js';
import type { SpaceDirectory } from '../../../../ports/outbound/spaces/space/space-directory.port.js';
import type { TasksUnitOfWork } from '../../../../ports/outbound/transactions/task/tasks-unit-of-work.port.js';
import type { ListDependencyPage } from '../../../../projections/dependency/list-dependency-page.projection.js';
import { ViewerResolver } from '../../../../services/member/viewer-resolver.service.js';
import type { ListListDependenciesInput } from './list-list-dependencies.input.js';

/** Pages the live dependency edges of a list the caller can read. */
export class ListListDependencies {
  // #region Properties
  /** Resolves current membership inside the same read snapshot. */
  private readonly viewers: ViewerResolver;
  // #endregion

  // #region Constructor
  /** Binds the tenant transaction and list authorization dependencies. */
  public constructor(
    private readonly work: TasksUnitOfWork,
    members: MemberDirectory,
    private readonly spaces: SpaceDirectory,
  ) {
    this.viewers = new ViewerResolver(members);
  }
  // #endregion

  // #region Methods
  /** Reads one page after confirming the caller can see the list. */
  public async execute(input: ListListDependenciesInput): Promise<ListDependencyPage> {
    return this.work.runReadOnly(
      async (store): Promise<ListDependencyPage> => {
        const viewer = await this.viewers.resolve(input.organizationId, input.actorUserId);
        const list = await this.spaces.findVisibleList(input.organizationId, viewer, input.listId);
        if (list === null) throw new TaskRefusal({ reason: 'list-not-found' });
        return store.dependencies.listForList(
          input.organizationId,
          input.listId,
          input.after,
          input.limit,
        );
      },
      { snapshot: true },
    );
  }
  // #endregion
}
