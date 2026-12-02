import { GetImportInternalParams } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

/** The import of the path. */
export class ImportPath extends zodDto(GetImportInternalParams) {}
