import { ListListDependenciesInternalParams } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

/** Identifies the list whose dependencies are requested. */
export class ListListDependenciesPath extends zodDto(ListListDependenciesInternalParams) {}
