import { RemapImportColumnsInternalBody } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

/** The fields of a column re-analysis (`ImportColumns`). */
export class ImportColumnsBody extends zodDto(RemapImportColumnsInternalBody) {}
