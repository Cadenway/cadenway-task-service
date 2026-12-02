import { CreateImportInternalBody } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';

import { knownTimeZone } from '../../../validation/imports/time-zone.validator.js';

/** The creation of an import (`ImportCreation`), its time zone known to the runtime. */
export class ImportCreationBody extends zodDto(
  CreateImportInternalBody.superRefine(knownTimeZone),
) {}
