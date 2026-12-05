import { ListListDependenciesInternalQueryParams } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

/** The page size and list-bound cursor for a list's dependency collection. */
export class ListListDependenciesQuery extends zodDto(ListListDependenciesInternalQueryParams) {}
