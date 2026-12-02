import { CancelImportInternalBody } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

/** The empty object a cancellation takes. */
export class ImportCancelBody extends zodDto(CancelImportInternalBody) {}
