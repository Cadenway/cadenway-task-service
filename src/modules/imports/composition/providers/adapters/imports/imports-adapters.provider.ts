import { CONFIG, InternalTokenSigner } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import { JobProducer } from '@cadenway/nest-jobs/runtime';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import {
  ANALYZE_IMPORT_QUEUE,
  DELETE_IMPORT_SOURCE_QUEUE,
  RUN_IMPORT_QUEUE,
} from '../../../../../../config/job-queues.js';
import { FindOrganizationMemberRoles } from '../../../../../organization-members/public/membership/find-organization-member-roles.js';
import { FindOrganizationMember } from '../../../../../organization-members/public/membership/find-organization-member.js';
import { CreateImportedList } from '../../../../../spaces/public/list/create-imported-list.js';
import { ResolveImportSpace } from '../../../../../spaces/public/space/resolve-import-space.js';
import { CreateImportedComments } from '../../../../../task-comments/public/comment/create-imported-comments.js';
import { CreateImportedTasks } from '../../../../../tasks/public/import/create-imported-tasks.js';
import { RecordImportedCommentActivity } from '../../../../../tasks/public/import/record-imported-comment-activity.js';
import type { ImportMembers } from '../../../../application/ports/outbound/members/imports/import-members.port.js';
import type { ImportSpaces } from '../../../../application/ports/outbound/spaces/imports/import-spaces.port.js';
import type { ImportSourceStorage } from '../../../../application/ports/outbound/storage/imports/import-source-storage.port.js';
import type { ImportsSystemUnitOfWork } from '../../../../application/ports/outbound/transactions/imports/imports-system-unit-of-work.port.js';
import type { ImportsUnitOfWork } from '../../../../application/ports/outbound/transactions/imports/imports-unit-of-work.port.js';
import type { ImportWriter } from '../../../../application/ports/outbound/writing/imports/import-writer.port.js';
import { OrganizationMembersImportMembers } from '../../../../infrastructure/adapters/organization-members/organization-members-import-members.adapter.js';
import { SpacesImportSpaces } from '../../../../infrastructure/adapters/spaces/spaces-import-spaces.adapter.js';
import { StorageImportSources } from '../../../../infrastructure/adapters/storage/storage-import-source.adapter.js';
import { ModulesImportWriter } from '../../../../infrastructure/adapters/writing/modules-import-writer.adapter.js';
import { SystemImportsUnitOfWork } from '../../../../infrastructure/persistence/drizzle/transactions/imports/system-imports.unit-of-work.js';
import { TenantImportsUnitOfWork } from '../../../../infrastructure/persistence/drizzle/transactions/imports/tenant-imports.unit-of-work.js';
import {
  IMPORT_MEMBERS,
  IMPORT_SOURCE_STORAGE,
  IMPORT_SPACES,
  IMPORT_WRITER,
  IMPORTS_SYSTEM_UNIT_OF_WORK,
  IMPORTS_UNIT_OF_WORK,
} from '../../../tokens/imports/imports-adapters.token.js';

/** The queues of the import jobs. */
const queues = {
  analyze: ANALYZE_IMPORT_QUEUE,
  run: RUN_IMPORT_QUEUE,
  deleteSource: DELETE_IMPORT_SOURCE_QUEUE,
} as const;

/**
 * Binds the ports of the imports module: the tenant unit of work and its job queues, the
 * membership copy, the spaces, the list, task and comment writes of the owning modules, and
 * storage-service, signed as task-service when its origin and the signing key are configured.
 */
export const importsAdapterProviders: readonly FactoryProvider[] = [
  {
    provide: IMPORTS_UNIT_OF_WORK,
    inject: [TenantTransactionRunner, JobProducer],
    useFactory: (runner: TenantTransactionRunner, jobs: JobProducer): ImportsUnitOfWork =>
      new TenantImportsUnitOfWork(runner, jobs, queues),
  },
  {
    provide: IMPORTS_SYSTEM_UNIT_OF_WORK,
    inject: [SystemTransactionRunner, JobProducer],
    useFactory: (runner: SystemTransactionRunner, jobs: JobProducer): ImportsSystemUnitOfWork =>
      new SystemImportsUnitOfWork(runner, jobs, queues),
  },
  {
    provide: IMPORT_MEMBERS,
    inject: [FindOrganizationMember, FindOrganizationMemberRoles],
    useFactory: (
      member: FindOrganizationMember,
      roles: FindOrganizationMemberRoles,
    ): ImportMembers => new OrganizationMembersImportMembers(member, roles),
  },
  {
    provide: IMPORT_SPACES,
    inject: [ResolveImportSpace],
    useFactory: (spaces: ResolveImportSpace): ImportSpaces => new SpacesImportSpaces(spaces),
  },
  {
    provide: IMPORT_WRITER,
    inject: [
      CreateImportedList,
      CreateImportedTasks,
      CreateImportedComments,
      RecordImportedCommentActivity,
    ],
    useFactory: (
      lists: CreateImportedList,
      tasks: CreateImportedTasks,
      comments: CreateImportedComments,
      activity: RecordImportedCommentActivity,
    ): ImportWriter => new ModulesImportWriter(lists, tasks, comments, activity),
  },
  {
    provide: IMPORT_SOURCE_STORAGE,
    inject: [CONFIG],
    useFactory: async (config: AppConfig): Promise<ImportSourceStorage> => {
      const origin = config.STORAGE_SERVICE_URL;
      const privateJwk = config.TASK_SERVICE_INTERNAL_TOKEN_PRIVATE_JWK;
      return new StorageImportSources(
        origin === undefined || privateJwk === undefined
          ? null
          : {
              origin,
              signer: await InternalTokenSigner.create({ issuer: 'task-service', privateJwk }),
            },
      );
    },
  },
];
