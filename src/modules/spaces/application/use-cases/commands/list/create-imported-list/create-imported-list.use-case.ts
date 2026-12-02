import { SpaceRefusal } from '../../../../models/space/space-refusal.model.js';
import type { CreateList } from '../create-list/create-list.use-case.js';
import type { CreateImportedListInput } from './create-imported-list.input.js';
import type { CreateImportedListOutput } from './create-imported-list.output.js';

/**
 * Creates one list of an import ("What is written" of `openapi/public/imports.yaml`): the ordinary
 * list creation, at the end of the space with the defaults of `POST /v1/spaces/{spaceId}/lists`
 * (no icon, the color `gris`, no sprint, "Accès de l’organisation" on), in the caller's tenant
 * transaction, its `list.created.v1` carrying `importId`. The creation checks `edit` on the space
 * again and holds the space `FOR SHARE`.
 */
export class CreateImportedList {
  // #region Constructor
  /** Uses the ordinary list creation. */
  public constructor(private readonly create: CreateList) {}
  // #endregion

  // #region Methods
  /** Whether an error is a refusal of the creation: the space is gone or the actor lost `edit`. */
  public static isRefusal(error: unknown): boolean {
    return error instanceof SpaceRefusal;
  }

  /** Creates the list and appends its fact. */
  public async execute(input: CreateImportedListInput): Promise<CreateImportedListOutput> {
    const created = await this.create.execute({
      organizationId: input.organizationId,
      actorUserId: input.actorUserId,
      spaceId: input.spaceId,
      name: input.name,
      icon: null,
      color: 'gris',
      sprint: null,
      organizationAccess: true,
      importId: input.importId,
    });
    return { listId: created.list.id, name: created.list.name };
  }
  // #endregion
}
