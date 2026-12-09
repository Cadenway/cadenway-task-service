import { DuplicateListInternalBody } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

/** The closed body required to duplicate a list, with the optional language of the copy suffix. */
export class DuplicateListBody extends zodDto(DuplicateListInternalBody) {}
