import { CONFIG } from '@cadenway/nest-common';
import { JobScheduler, JobWorkerRegistry } from '@cadenway/nest-jobs/runtime';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import {
  ANALYZE_IMPORT_QUEUE,
  DELETE_IMPORT_SOURCE_QUEUE,
  IMPORT_PHASE_RETRY_LIMIT,
  RECONCILE_IMPORTS_QUEUE,
  RUN_IMPORT_QUEUE,
} from '../../../../../../config/job-queues.js';
import type { ImportMembers } from '../../../../application/ports/outbound/members/imports/import-members.port.js';
import type { ImportSpaces } from '../../../../application/ports/outbound/spaces/imports/import-spaces.port.js';
import type { ImportSourceStorage } from '../../../../application/ports/outbound/storage/imports/import-source-storage.port.js';
import type { ImportsSystemUnitOfWork } from '../../../../application/ports/outbound/transactions/imports/imports-system-unit-of-work.port.js';
import type { ImportsUnitOfWork } from '../../../../application/ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import type { ImportWriter } from '../../../../application/ports/outbound/writing/imports/import-writer.port.js';
import { AnalyzeImport } from '../../../../application/use-cases/commands/imports/analyze-import/analyze-import.use-case.js';
import { CancelImport } from '../../../../application/use-cases/commands/imports/cancel-import/cancel-import.use-case.js';
import { CreateImport } from '../../../../application/use-cases/commands/imports/create-import/create-import.use-case.js';
import { DeleteImportSource } from '../../../../application/use-cases/commands/imports/delete-import-source/delete-import-source.use-case.js';
import { ReconcileImports } from '../../../../application/use-cases/commands/imports/reconcile-imports/reconcile-imports.use-case.js';
import { RemapImportColumns } from '../../../../application/use-cases/commands/imports/remap-import-columns/remap-import-columns.use-case.js';
import { ReserveImportUpload } from '../../../../application/use-cases/commands/imports/reserve-import-upload/reserve-import-upload.use-case.js';
import { RunImport } from '../../../../application/use-cases/commands/imports/run-import/run-import.use-case.js';
import { StartImport } from '../../../../application/use-cases/commands/imports/start-import/start-import.use-case.js';
import { CheckImportAccess } from '../../../../application/use-cases/queries/imports/check-import-access/check-import-access.use-case.js';
import { CheckImportsEnabled } from '../../../../application/use-cases/queries/imports/check-imports-enabled/check-imports-enabled.use-case.js';
import { GetImportReport } from '../../../../application/use-cases/queries/imports/get-import-report/get-import-report.use-case.js';
import { GetImport } from '../../../../application/use-cases/queries/imports/get-import/get-import.use-case.js';
import { ListImports } from '../../../../application/use-cases/queries/imports/list-imports/list-imports.use-case.js';
import { AnalyzeImportHandler } from '../../../../presentation/jobs/handlers/imports/analyze-import.handler.js';
import { DeleteImportSourceHandler } from '../../../../presentation/jobs/handlers/imports/delete-import-source.handler.js';
import { ReconcileImportsHandler } from '../../../../presentation/jobs/handlers/imports/reconcile-imports.handler.js';
import { RunImportHandler } from '../../../../presentation/jobs/handlers/imports/run-import.handler.js';
import {
  IMPORT_MEMBERS,
  IMPORT_SOURCE_STORAGE,
  IMPORT_SPACES,
  IMPORT_WRITER,
  IMPORTS_SYSTEM_UNIT_OF_WORK,
  IMPORTS_UNIT_OF_WORK,
} from '../../../tokens/imports/imports-adapters.token.js';

/** The use cases a request reaches with the unit of work and the membership copy only. */
const memberUseCases = [
  ReserveImportUpload,
  RemapImportColumns,
  CancelImport,
  GetImport,
  ListImports,
  GetImportReport,
  CheckImportAccess,
] as const;

/** Binds the use cases and the job workers of the imports module. */
export const importsUseCaseProviders: readonly FactoryProvider[] = [
  ...memberUseCases.map((UseCase): FactoryProvider => ({
    provide: UseCase,
    inject: [IMPORTS_UNIT_OF_WORK, IMPORT_MEMBERS],
    useFactory: (work: ImportsUnitOfWork, members: ImportMembers) => new UseCase(work, members),
  })),
  {
    provide: CreateImport,
    inject: [IMPORTS_UNIT_OF_WORK, IMPORT_MEMBERS, IMPORT_SPACES],
    useFactory: (
      work: ImportsUnitOfWork,
      members: ImportMembers,
      spaces: ImportSpaces,
    ): CreateImport => new CreateImport(work, members, spaces),
  },
  {
    provide: StartImport,
    inject: [IMPORTS_UNIT_OF_WORK, IMPORT_MEMBERS, IMPORT_SPACES],
    useFactory: (
      work: ImportsUnitOfWork,
      members: ImportMembers,
      spaces: ImportSpaces,
    ): StartImport => new StartImport(work, members, spaces),
  },
  {
    provide: CheckImportsEnabled,
    inject: [CONFIG],
    useFactory: (config: AppConfig): CheckImportsEnabled =>
      new CheckImportsEnabled(config.TASK_IMPORTS_ENABLED),
  },
  {
    provide: AnalyzeImportHandler,
    inject: [
      JobWorkerRegistry,
      IMPORTS_UNIT_OF_WORK,
      IMPORT_SOURCE_STORAGE,
      IMPORT_MEMBERS,
      IMPORT_SPACES,
    ],
    useFactory: (
      workers: JobWorkerRegistry,
      work: ImportsUnitOfWork,
      storage: ImportSourceStorage,
      members: ImportMembers,
      spaces: ImportSpaces,
    ): AnalyzeImportHandler =>
      new AnalyzeImportHandler(
        workers,
        new AnalyzeImport(work, storage, members, spaces),
        ANALYZE_IMPORT_QUEUE,
        IMPORT_PHASE_RETRY_LIMIT,
      ),
  },
  {
    provide: RunImportHandler,
    inject: [
      JobWorkerRegistry,
      IMPORTS_UNIT_OF_WORK,
      IMPORT_SOURCE_STORAGE,
      IMPORT_MEMBERS,
      IMPORT_SPACES,
      IMPORT_WRITER,
    ],
    useFactory: (
      workers: JobWorkerRegistry,
      work: ImportsUnitOfWork,
      storage: ImportSourceStorage,
      members: ImportMembers,
      spaces: ImportSpaces,
      writer: ImportWriter,
    ): RunImportHandler =>
      new RunImportHandler(
        workers,
        new RunImport(work, storage, members, spaces, writer),
        RUN_IMPORT_QUEUE,
        IMPORT_PHASE_RETRY_LIMIT,
      ),
  },
  {
    provide: DeleteImportSourceHandler,
    inject: [JobWorkerRegistry, IMPORT_SOURCE_STORAGE],
    useFactory: (
      workers: JobWorkerRegistry,
      storage: ImportSourceStorage,
    ): DeleteImportSourceHandler =>
      new DeleteImportSourceHandler(
        workers,
        new DeleteImportSource(storage),
        DELETE_IMPORT_SOURCE_QUEUE,
      ),
  },
  {
    provide: ReconcileImportsHandler,
    inject: [JobWorkerRegistry, JobScheduler, IMPORTS_SYSTEM_UNIT_OF_WORK],
    useFactory: (
      workers: JobWorkerRegistry,
      scheduler: JobScheduler,
      work: ImportsSystemUnitOfWork,
    ): ReconcileImportsHandler =>
      new ReconcileImportsHandler(
        workers,
        scheduler,
        new ReconcileImports(work),
        RECONCILE_IMPORTS_QUEUE,
      ),
  },
];
