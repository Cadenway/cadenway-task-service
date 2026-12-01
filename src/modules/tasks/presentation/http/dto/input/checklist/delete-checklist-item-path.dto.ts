import { DeleteChecklistItemInternalParams } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

/**
 * Class DeleteChecklistItemPath
 *
 * @description
 * Path of `DELETE /internal/v1/tasks/{taskKey}/checklist-items/{checklistItemId}`: the key of the
 * task and the id of the item, a UUID in either case, else `400 request.invalid`.
 */
export class DeleteChecklistItemPath extends zodDto(DeleteChecklistItemInternalParams) {}
