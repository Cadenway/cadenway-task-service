import { DuplicateTaskInternalBody } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

/** The closed body required to duplicate one task, with the optional language of the copy suffix. */
export class DuplicateTaskBody extends zodDto(DuplicateTaskInternalBody) {}
