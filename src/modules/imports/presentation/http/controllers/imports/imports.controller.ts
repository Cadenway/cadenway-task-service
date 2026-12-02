import type {
  Import,
  ImportPage,
  ImportUploadReservation,
} from '@cadenway/contracts/types/internal/task-service';
import { formatEtag, InternalAccess } from '@cadenway/nest-common';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';

import type { ImportView } from '../../../../application/projections/imports/import-view.projection.js';
import { CancelImport } from '../../../../application/use-cases/commands/imports/cancel-import/cancel-import.use-case.js';
import { CreateImport } from '../../../../application/use-cases/commands/imports/create-import/create-import.use-case.js';
import { RemapImportColumns } from '../../../../application/use-cases/commands/imports/remap-import-columns/remap-import-columns.use-case.js';
import { ReserveImportUpload } from '../../../../application/use-cases/commands/imports/reserve-import-upload/reserve-import-upload.use-case.js';
import { StartImport } from '../../../../application/use-cases/commands/imports/start-import/start-import.use-case.js';
import { GetImportReport } from '../../../../application/use-cases/queries/imports/get-import-report/get-import-report.use-case.js';
import { GetImport } from '../../../../application/use-cases/queries/imports/get-import/get-import.use-case.js';
import { ListImports } from '../../../../application/use-cases/queries/imports/list-imports/list-imports.use-case.js';
import { ImportCancelBody } from '../../dto/input/imports/import-cancel-body.dto.js';
import { ImportColumnsBody } from '../../dto/input/imports/import-columns-body.dto.js';
import { ImportCreationBody } from '../../dto/input/imports/import-creation-body.dto.js';
import { ImportPageQuery } from '../../dto/input/imports/import-page-query.dto.js';
import { ImportPath } from '../../dto/input/imports/import-path.dto.js';
import { ImportStartBody } from '../../dto/input/imports/import-start-body.dto.js';
import { ImportUploadBody } from '../../dto/input/imports/import-upload-body.dto.js';
import { answerImports } from '../../errors/imports/imports.problem.js';
import { ImportReplayAccessGuard } from '../../guards/imports/import-replay-access.guard.js';
import { ImportsEnabledGuard } from '../../guards/imports/imports-enabled.guard.js';
import { importActor } from '../../mappers/imports/import-actor.mapper.js';
import {
  importResponse,
  pagePosition,
  pageResponse,
  uploadResponse,
} from '../../mappers/imports/import-response.mapper.js';
import { importVersionCondition } from '../../mappers/imports/import-version-condition.mapper.js';

/**
 * The internal routes of the imports (`openapi/internal/task-service.yaml`, tag `imports`), for
 * the API gateway and a person of an organization. Every route answers `404 http.not-found` while
 * `TASK_IMPORTS_ENABLED` is off; the reservation and the creation replay their answer for an
 * `Idempotency-Key` once the person is checked again.
 */
@Controller('internal/v1')
@InternalAccess({ issuers: ['api-gateway'], actors: ['user'], organization: 'required' })
@UseGuards(ImportsEnabledGuard)
export class ImportsController {
  // #region Constructor
  /** Binds the use cases. */
  public constructor(
    private readonly reserveUpload: ReserveImportUpload,
    private readonly createImport: CreateImport,
    private readonly listImports: ListImports,
    private readonly getImport: GetImport,
    private readonly remapColumns: RemapImportColumns,
    private readonly startImport: StartImport,
    private readonly cancelImport: CancelImport,
    private readonly importReport: GetImportReport,
  ) {}
  // #endregion

  // #region Methods
  /** `reserveImportUploadInternal`: `201` with the reservation and its `Location`. */
  @Post('import-uploads')
  @HttpCode(201)
  @UseGuards(ImportReplayAccessGuard)
  public async reserve(
    @Body() body: ImportUploadBody,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ImportUploadReservation> {
    const reservation = await answerImports(() =>
      this.reserveUpload.execute({
        ...importActor(),
        source: body.source,
        fileName: body.fileName,
        contentType: body.contentType,
        sizeBytes: body.sizeBytes,
      }),
    );
    response.setHeader('Location', `/internal/v1/import-uploads/${reservation.uploadId}`);
    return uploadResponse(reservation);
  }

  /** `createImportInternal`: `201` with the import in `analyzing`, its `Location` and `ETag`. */
  @Post('imports')
  @HttpCode(201)
  @UseGuards(ImportReplayAccessGuard)
  public async create(
    @Body() body: ImportCreationBody,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Import> {
    const created = await answerImports(() =>
      this.createImport.execute({
        ...importActor(),
        uploadId: body.uploadId.toLowerCase(),
        spaceId: body.spaceId.toLowerCase(),
        timeZone: body.timeZone,
        dateOrder: body.dateOrder ?? 'day-first',
      }),
    );
    response.setHeader('Location', `/internal/v1/imports/${created.id}`);
    return this.answer(created, response);
  }

  /** `listImportsInternal`: one page of the person's imports, newest first. */
  @Get('imports')
  public async list(@Query() query: ImportPageQuery): Promise<ImportPage> {
    const actor = importActor();
    const after = pagePosition(query.cursor, actor.organizationId, actor.actorUserId);
    const page = await answerImports(() =>
      this.listImports.execute({ ...actor, after, limit: query.limit }),
    );
    return pageResponse(page, actor.organizationId, actor.actorUserId);
  }

  /** `getImportInternal`: the import and its `ETag`. */
  @Get('imports/:importId')
  public async get(
    @Param() path: ImportPath,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Import> {
    const found = await answerImports(() =>
      this.getImport.execute({ ...importActor(), importId: path.importId.toLowerCase() }),
    );
    return this.answer(found, response);
  }

  /** `remapImportColumnsInternal`: `202` with the import analyzing again, or unchanged. */
  @Post('imports/:importId/columns')
  @HttpCode(202)
  public async columns(
    @Param() path: ImportPath,
    @Body() body: ImportColumnsBody,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Import> {
    const expectedVersions = importVersionCondition(ifMatch);
    const remapped = await answerImports(() =>
      this.remapColumns.execute({
        ...importActor(),
        importId: path.importId.toLowerCase(),
        expectedVersions,
        columnMapping: body.columnMapping,
      }),
    );
    return this.answer(remapped, response);
  }

  /** `startImportInternal`: `202` with the import queued, or as it is for the same body. */
  @Post('imports/:importId/start')
  @HttpCode(202)
  public async start(
    @Param() path: ImportPath,
    @Body() body: ImportStartBody,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Import> {
    const expectedVersions = importVersionCondition(ifMatch);
    const started = await answerImports(() =>
      this.startImport.execute({
        ...importActor(),
        importId: path.importId.toLowerCase(),
        expectedVersions,
        mapping: {
          statusMapping: body.statusMapping ?? [],
          memberMapping: (body.memberMapping ?? []).map((entry) => ({
            value: entry.value,
            userId: entry.userId.toLowerCase(),
          })),
        },
      }),
    );
    return this.answer(started, response);
  }

  /** `cancelImportInternal`: `200` with the import cancelled. */
  @Post('imports/:importId/cancel')
  @HttpCode(200)
  public async cancel(
    @Param() path: ImportPath,
    @Body() _body: ImportCancelBody,
    @Headers('if-match') ifMatch: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Import> {
    const expectedVersions = importVersionCondition(ifMatch);
    const cancelled = await answerImports(() =>
      this.cancelImport.execute({
        ...importActor(),
        importId: path.importId.toLowerCase(),
        expectedVersions,
      }),
    );
    return this.answer(cancelled, response);
  }

  /** `getImportReportInternal`: the CSV report of a completed import, as an attachment. */
  @Get('imports/:importId/report')
  public async report(
    @Param() path: ImportPath,
    @Res({ passthrough: true }) response: Response,
  ): Promise<string> {
    const importId = path.importId.toLowerCase();
    const report = await answerImports(() =>
      this.importReport.execute({ ...importActor(), importId }),
    );
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', `attachment; filename="import-${importId}.csv"`);
    return report;
  }

  /** Sets the `ETag` of the import and answers it in the shape of the contract. */
  private answer(view: ImportView, response: Response): Import {
    response.setHeader('ETag', formatEtag(view.version));
    return importResponse(view);
  }
  // #endregion
}
