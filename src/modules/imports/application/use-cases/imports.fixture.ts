import { Import } from '../../domain/aggregates/import/import.aggregate.js';
import type { ImportDraft } from '../../domain/value-objects/import/import-draft.value-object.js';
import { UNCHANGED_SPACE_STATUSES } from '../../domain/value-objects/import/import-space-statuses.value-object.js';
import type { ImportSpaceStatuses } from '../../domain/value-objects/import/import-space-statuses.value-object.js';
import type { ImportUploadState } from '../../domain/value-objects/import/import-upload-state.value-object.js';
import type { ReportEntry } from '../../domain/value-objects/import/report-entry.value-object.js';
import type { ImportPagePosition } from '../models/imports/import-page-position.model.js';
import type { ImportSourceContent } from '../models/imports/import-source-content.model.js';
import type { ImportSpace } from '../models/imports/import-space.model.js';
import type { ImportsStore } from '../models/imports/imports-store.model.js';
import type { ImportMembers } from '../ports/outbound/members/imports/import-members.port.js';
import type { ImportSpaces } from '../ports/outbound/spaces/imports/import-spaces.port.js';
import type { ImportSourceStorage } from '../ports/outbound/storage/imports/import-source-storage.port.js';
import type { ImportsUnitOfWork } from '../ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import type { ImportWriter } from '../ports/outbound/writing/imports/import-writer.port.js';
import { AnalyzeImport } from './commands/imports/analyze-import/analyze-import.use-case.js';
import { CancelImport } from './commands/imports/cancel-import/cancel-import.use-case.js';
import { CreateImport } from './commands/imports/create-import/create-import.use-case.js';
import { ReconcileImports } from './commands/imports/reconcile-imports/reconcile-imports.use-case.js';
import { RemapImportColumns } from './commands/imports/remap-import-columns/remap-import-columns.use-case.js';
import { ReserveImportUpload } from './commands/imports/reserve-import-upload/reserve-import-upload.use-case.js';
import { RunImport } from './commands/imports/run-import/run-import.use-case.js';
import { StartImport } from './commands/imports/start-import/start-import.use-case.js';
import { GetImportReport } from './queries/imports/get-import-report/get-import-report.use-case.js';
import { GetImport } from './queries/imports/get-import/get-import.use-case.js';
import { ListImports } from './queries/imports/list-imports/list-imports.use-case.js';

/* In-memory adapters of the imports module, with the people of the mockup (Atelier Nord). */

export const ATELIER_NORD = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
export const CAMILLE = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e11';
export const INES = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e12';
export const HUGO = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e13';
export const LEA = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e14';
export const PRODUIT = '019a7000-1a2b-7c3d-8e4f-5a6b7c8d9e05';
export const T0 = new Date('2026-11-08T10:12:00.000Z');

/** A unit of work over in-memory rows, which rolls back what a failed work changed. */
export class InMemoryImports implements ImportsUnitOfWork {
  // #region Properties
  /** The reservations by id. */
  public uploads = new Map<string, ImportUploadState>();

  /** The imports by id. */
  public imports = new Map<string, Import>();

  /** The report rows by import. */
  public reports = new Map<string, readonly ReportEntry[]>();

  /** The jobs enqueued by committed work, in order. */
  public jobs: string[] = [];

  /** The instant of the next transactions. */
  public now: Date = T0;

  /** The locks taken, in order. */
  public readonly locks: string[] = [];

  /** The numbers of the units of work that fail before they start, counted from 1. */
  public readonly failing = new Set<number>();

  /** The units of work run so far. */
  public runs = 0;

  /** The sequence of the ids given. */
  private sequence = 0;
  // #endregion

  // #region Methods
  /** Moves the clock. */
  public advance(milliseconds: number): void {
    this.now = new Date(this.now.getTime() + milliseconds);
  }

  /** The import with this id. */
  public stored(id: string): Import {
    const found = this.imports.get(id);
    if (found === undefined) throw new Error(`No import ${id}`);
    return found;
  }

  /** Runs the work on copies, kept only when it resolves. */
  public async run<TResult>(work: (store: ImportsStore) => Promise<TResult>): Promise<TResult> {
    const uploads = new Map(this.uploads);
    const imports = new Map(this.imports);
    const reports = new Map(this.reports);
    const jobs = [...this.jobs];
    this.runs += 1;
    if (this.failing.has(this.runs)) throw new Error('The database is unavailable.');
    try {
      return await work(this.store());
    } catch (error: unknown) {
      this.uploads = uploads;
      this.imports = imports;
      this.reports = reports;
      this.jobs = jobs;
      throw error;
    }
  }

  /** The next id. */
  private nextId(prefix: string): string {
    this.sequence += 1;
    return `${prefix}-${String(this.sequence).padStart(12, '0')}`;
  }

  /** The store of one unit of work. */
  private store(): ImportsStore {
    return {
      clock: { now: () => Promise.resolve(this.now) },
      jobs: {
        enqueueAnalysis: (_organizationId, importId, generation) => {
          this.jobs.push(`analyze:${importId}:${String(generation)}`);
          return Promise.resolve();
        },
        enqueueRun: (_organizationId, importId) => {
          this.jobs.push(`run:${importId}`);
          return Promise.resolve();
        },
        enqueueSourceDeletion: (_organizationId, uploadId) => {
          this.jobs.push(`delete:${uploadId}`);
          return Promise.resolve();
        },
      },
      imports: {
        lockActor: (organizationId, userId) => {
          this.locks.push(`actor:${organizationId}:${userId}`);
          return Promise.resolve();
        },
        countUnusedUploads: (organizationId, userId, since) =>
          Promise.resolve(
            [...this.uploads.values()].filter(
              (upload) =>
                upload.organizationId === organizationId &&
                upload.createdBy === userId &&
                upload.importId === null &&
                upload.createdAt > since,
            ).length,
          ),
        insertUpload: (upload) => {
          const stored = { ...upload, id: this.nextId('019a7010-4b5c-7d6e-8f7a') };
          this.uploads.set(stored.id, stored);
          return Promise.resolve(stored);
        },
        findUpload: (organizationId, uploadId) => {
          const upload = this.uploads.get(uploadId);
          return Promise.resolve(upload?.organizationId === organizationId ? upload : null);
        },
        markUploadUsed: (_organizationId, uploadId, importId) => {
          const upload = this.uploads.get(uploadId);
          if (upload !== undefined) this.uploads.set(uploadId, { ...upload, importId });
          return Promise.resolve();
        },
        insert: (draft: ImportDraft) => {
          const created = Import.restore({ ...draft, id: this.nextId('019a7010-5c6d-7e8f-9a0b') });
          this.imports.set(created.snapshot.id, created);
          return Promise.resolve(created);
        },
        find: (organizationId, importId) => {
          const found = this.imports.get(importId);
          return Promise.resolve(found?.snapshot.organizationId === organizationId ? found : null);
        },
        lockOverdue: (now, limit) =>
          Promise.resolve(
            [...this.imports.values()]
              .filter((entry) => entry.settle(now) !== entry)
              .slice(0, limit),
          ),
        lockActive: (organizationId, userId) =>
          Promise.resolve(
            [...this.imports.values()].filter(
              (entry) =>
                entry.snapshot.organizationId === organizationId &&
                entry.snapshot.createdBy === userId &&
                !entry.terminal,
            ),
          ),
        save: (before, after) => {
          if (this.imports.get(before.snapshot.id)?.snapshot.version !== before.snapshot.version) {
            throw new Error('Stale import');
          }
          this.imports.set(after.snapshot.id, after);
          return Promise.resolve();
        },
        page: (organizationId, userId, after: ImportPagePosition | null, limit, readableSince) =>
          Promise.resolve(
            [...this.imports.values()]
              .filter(
                (entry) =>
                  entry.snapshot.organizationId === organizationId &&
                  entry.snapshot.createdBy === userId &&
                  (entry.snapshot.endedAt === null || entry.snapshot.endedAt > readableSince) &&
                  (after === null ||
                    entry.snapshot.createdAt < after.createdAt ||
                    (entry.snapshot.createdAt.getTime() === after.createdAt.getTime() &&
                      entry.snapshot.id < after.id)),
              )
              .sort(
                (left, right) =>
                  right.snapshot.createdAt.getTime() - left.snapshot.createdAt.getTime() ||
                  (right.snapshot.id > left.snapshot.id ? 1 : -1),
              )
              .slice(0, limit),
          ),
        insertReport: (_organizationId, importId, entries) => {
          this.reports.set(importId, entries);
          return Promise.resolve();
        },
        readReport: (_organizationId, importId) =>
          Promise.resolve(this.reports.get(importId) ?? []),
      },
    };
  }
  // #endregion
}

/** A membership copy with fixed roles. */
export class FakeMembers implements ImportMembers {
  // #region Constructor
  /** Starts with the given roles. */
  public constructor(
    public roles: Map<string, 'owner' | 'admin' | 'member' | 'guest'> = new Map([
      [CAMILLE, 'owner'],
      [INES, 'member'],
      [HUGO, 'guest'],
    ]),
    public unavailable: boolean = false,
  ) {}
  // #endregion

  // #region Methods
  /** The role of one account. */
  public roleOf(
    _organizationId: string,
    userId: string,
  ): Promise<'owner' | 'admin' | 'member' | 'guest' | null> {
    return Promise.resolve(this.roles.get(userId) ?? null);
  }

  /** The roles of several accounts, or the failure of the membership state. */
  public rolesOf(
    _organizationId: string,
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, 'owner' | 'admin' | 'member' | 'guest' | null> | null> {
    if (this.unavailable) return Promise.resolve(null);
    return Promise.resolve(
      new Map(userIds.map((userId) => [userId, this.roles.get(userId) ?? null])),
    );
  }
  // #endregion
}

/** A space with a fixed role and statuses. */
export class FakeSpaces implements ImportSpaces {
  // #region Properties
  /** The requests, in order. */
  public readonly calls: { readonly spaceId: string; readonly lock: boolean }[] = [];
  // #endregion

  // #region Constructor
  /** Starts with `edit` on a space with the default statuses. */
  public constructor(
    public role: 'edit' | 'comment' | 'view' | null | 'unseen' = 'edit',
    public statuses: ImportSpaceStatuses = UNCHANGED_SPACE_STATUSES,
  ) {}
  // #endregion

  // #region Methods
  /** The member's view of the space. */
  public resolve(
    _organizationId: string,
    _viewer: unknown,
    spaceId: string,
    lock: boolean,
  ): Promise<ImportSpace> {
    this.calls.push({ spaceId, lock });
    return Promise.resolve(
      this.role === 'unseen'
        ? { outcome: 'unseen' }
        : { outcome: 'seen', role: this.role, statuses: this.statuses },
    );
  }
  // #endregion
}

/** Storage holding files by reservation. */
export class FakeStorage implements ImportSourceStorage {
  // #region Properties
  /** The files by reservation. */
  public readonly files = new Map<string, Uint8Array>();

  /** The reservations deleted, in order. */
  public readonly deleted: string[] = [];

  /** Whether Storage fails. */
  public failing = false;
  // #endregion

  // #region Methods
  /** Stores a text file. */
  public put(uploadId: string, text: string): void {
    this.files.set(uploadId, new TextEncoder().encode(text));
  }

  /** Reads a file. */
  public read(_organizationId: string, uploadId: string): Promise<ImportSourceContent> {
    if (this.failing) return Promise.reject(new Error('Storage is unavailable'));
    const bytes = this.files.get(uploadId);
    return Promise.resolve(bytes === undefined ? { kind: 'missing' } : { kind: 'read', bytes });
  }

  /** Deletes a file. */
  public delete(_organizationId: string, uploadId: string): Promise<void> {
    if (this.failing) return Promise.reject(new Error('Storage is unavailable'));
    this.files.delete(uploadId);
    this.deleted.push(uploadId);
    return Promise.resolve();
  }
  // #endregion
}

/** The list, task and comment writes, recorded. */
export class FakeWriter implements ImportWriter {
  // #region Properties
  /** The lists created. */
  public readonly lists: { readonly name: string; readonly importId: string }[] = [];

  /** The tasks created. */
  public readonly tasks: Parameters<ImportWriter['createTasks']>[0]['tasks'][number][] = [];

  /** The comments created. */
  public readonly comments: { readonly taskId: string; readonly body: string }[] = [];

  /** Whether the space is gone at the first list. */
  public spaceGone = false;
  // #endregion

  // #region Methods
  /** Records a list. */
  public createList(
    input: Parameters<ImportWriter['createList']>[0],
  ): Promise<{ readonly listId: string; readonly name: string } | null> {
    if (this.spaceGone) return Promise.resolve(null);
    this.lists.push({ name: input.name, importId: input.importId });
    return Promise.resolve({ listId: `list-${String(this.lists.length)}`, name: input.name });
  }

  /** Records tasks with the keys of "Produit". */
  public createTasks(
    input: Parameters<ImportWriter['createTasks']>[0],
  ): Promise<
    readonly { readonly taskId: string; readonly key: string; readonly listId: string }[]
  > {
    const first = this.tasks.length;
    this.tasks.push(...input.tasks);
    return Promise.resolve(
      input.tasks.map((task, index) => ({
        taskId: `task-${String(first + index + 1)}`,
        key: `PRO-${String(first + index + 4)}`,
        listId: task.listId,
      })),
    );
  }

  /** Records comments. */
  public createComments(input: Parameters<ImportWriter['createComments']>[0]): Promise<number> {
    this.comments.push(...input.comments.map(({ taskId, body }) => ({ taskId, body })));
    return Promise.resolve(input.comments.length);
  }
  // #endregion
}

/** Every use case of the module over the same in-memory adapters. */
export class ImportScenario {
  // #region Properties
  /** The rows. */
  public readonly work = new InMemoryImports();

  /** The membership copy. */
  public readonly members = new FakeMembers();

  /** The target space. */
  public readonly spaces = new FakeSpaces();

  /** Storage. */
  public readonly storage = new FakeStorage();

  /** The writes of a run. */
  public readonly writer = new FakeWriter();

  /** `ReserveImportUpload`. */
  public readonly reserve = new ReserveImportUpload(this.work, this.members);

  /** `CreateImport`. */
  public readonly create = new CreateImport(this.work, this.members, this.spaces);

  /** `RemapImportColumns`. */
  public readonly remap = new RemapImportColumns(this.work, this.members);

  /** `StartImport`. */
  public readonly start = new StartImport(this.work, this.members, this.spaces);

  /** `CancelImport`. */
  public readonly cancel = new CancelImport(this.work, this.members);

  /** `GetImport`. */
  public readonly get = new GetImport(this.work, this.members);

  /** `ListImports`. */
  public readonly list = new ListImports(this.work, this.members);

  /** `GetImportReport`. */
  public readonly report = new GetImportReport(this.work, this.members);

  /** `AnalyzeImport`. */
  public readonly analyze = new AnalyzeImport(this.work, this.storage, this.members, this.spaces);

  /** `ReconcileImports`, the system unit of work being the same rows. */
  public readonly reconcile = new ReconcileImports(this.work);

  /** `RunImport`. */
  public readonly run = new RunImport(
    this.work,
    this.storage,
    this.members,
    this.spaces,
    this.writer,
  );
  // #endregion

  // #region Methods
  /** Reserves an upload of Camille and stores the file. */
  public async upload(
    source: 'trello' | 'jira' | 'csv',
    text: string,
    actorUserId: string = CAMILLE,
  ): Promise<string> {
    const json = source === 'trello';
    const reservation = await this.reserve.execute({
      organizationId: ATELIER_NORD,
      actorUserId,
      source,
      fileName: json ? 'produit.json' : 'export-projets.csv',
      contentType: json ? 'application/json' : 'text/csv',
      sizeBytes: text.length,
    });
    this.storage.put(reservation.uploadId, text);
    return reservation.uploadId;
  }

  /** Uploads and creates an import of Camille into "Produit". */
  public async created(source: 'trello' | 'jira' | 'csv', text: string): Promise<string> {
    const uploadId = await this.upload(source, text);
    const created = await this.create.execute({
      organizationId: ATELIER_NORD,
      actorUserId: CAMILLE,
      uploadId,
      spaceId: PRODUIT,
      timeZone: 'Europe/Paris',
      dateOrder: 'day-first',
    });
    return created.id;
  }

  /** Creates an import and runs its first analysis. */
  public async ready(source: 'trello' | 'jira' | 'csv', text: string): Promise<string> {
    const importId = await this.created(source, text);
    await this.analyze.execute({
      organizationId: ATELIER_NORD,
      importId,
      generation: 1,
      lastAttempt: false,
    });
    return importId;
  }
  // #endregion
}
