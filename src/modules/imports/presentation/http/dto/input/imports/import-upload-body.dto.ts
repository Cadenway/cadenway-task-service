import { ReserveImportUploadInternalBody } from '@cadenway/contracts/validators/internal/task-service';
import { zodDto } from '@cadenway/nest-common';
import { z } from 'zod';

/**
 * The declaration of a file to upload (`StartImportUpload`). The size is not bounded here: a file
 * above 20 MiB answers `422 import.file-too-large`, as the contract says, not `400`.
 */
export class ImportUploadBody extends zodDto(
  ReserveImportUploadInternalBody.extend({ sizeBytes: z.number().int().min(1) }),
) {}
