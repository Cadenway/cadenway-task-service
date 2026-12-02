import { StartImportInternalBody } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

/** The mapping of `start` (`ImportStart`), each member optional. */
export class ImportStartBody extends zodDto(StartImportInternalBody) {}
