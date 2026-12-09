import { DuplicateSavedViewInternalBody } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

/** Validates the required closed duplication object and its optional copy suffix language. */
export class DuplicateSavedViewBody extends zodDto(DuplicateSavedViewInternalBody) {}
