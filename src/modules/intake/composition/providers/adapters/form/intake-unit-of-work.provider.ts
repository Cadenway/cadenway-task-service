import { getOrganizationContext, runWithOrganizationContext } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import { OutboxWriter } from '@cadenway/nest-messaging/outbox';
import type { FactoryProvider } from '@nestjs/common';

import { IsOrganizationIntakeStopped } from '../../../../../organization-deletion/public/deletion/is-organization-intake-stopped.js';
import { FindOrganizationMember } from '../../../../../organization-members/public/membership/find-organization-member.js';
import { ResolveIntakePlacement } from '../../../../../spaces/public/intake/resolve-intake-placement.js';
import { CreateIntakeTask } from '../../../../../tasks/public/intake/create-intake-task.js';
import { ResolveIntakeContactTask } from '../../../../../tasks/public/intake/resolve-intake-contact-task.js';
import type { IntakeStore } from '../../../../application/models/form/intake-store.model.js';
import { IntakeFormError } from '../../../../domain/errors/form/intake-form.error.js';
import type { IntakeUnitOfWork } from '../../../../application/ports/outbound/transactions/form/intake-unit-of-work.port.js';
import { IntakePublicationLookup } from '../../../../infrastructure/persistence/drizzle/repositories/form/intake-publication-lookup.repository.js';
import { INTAKE_UNIT_OF_WORK } from '../../../tokens/form/intake-unit-of-work.token.js';
import { createIntakeStore } from './create-intake-store.provider.js';

/** Preserves authenticated scope or enters the tenant established by the public-key lookup. */
function inIntakeTenant<T>(organizationId: string, work: () => Promise<T>): Promise<T> {
  const context = getOrganizationContext();
  if (context?.organizationId?.toLowerCase() === organizationId) return work();
  if (context?.organizationId === null && context.actor.type === 'system') {
    return runWithOrganizationContext({ ...context, organizationId }, work);
  }
  throw new Error('Intake requires a matching organization or an unscoped system actor.');
}

/** Whether the caller is the gateway's unscoped system actor relaying an applicant. */
function isApplicant(): boolean {
  const context = getOrganizationContext();
  return context?.organizationId === null && context.actor.type === 'system';
}

/**
 * Connects system lookup and tenant storage without nesting their transactions. In an applicant's
 * transaction, an organization whose intake the deletion stopped refuses the operation as an
 * unknown key, under the shared deletion lock of the organization.
 */
export const intakeUnitOfWorkProvider: FactoryProvider<IntakeUnitOfWork> = {
  provide: INTAKE_UNIT_OF_WORK,
  inject: [
    SystemTransactionRunner,
    TenantTransactionRunner,
    FindOrganizationMember,
    ResolveIntakePlacement,
    CreateIntakeTask,
    ResolveIntakeContactTask,
    OutboxWriter,
    IsOrganizationIntakeStopped,
  ],
  useFactory: (
    system: SystemTransactionRunner,
    tenant: TenantTransactionRunner,
    members: FindOrganizationMember,
    placement: ResolveIntakePlacement,
    tasks: CreateIntakeTask,
    contactTask: ResolveIntakeContactTask,
    outbox: OutboxWriter,
    intakeStopped: Pick<IsOrganizationIntakeStopped, 'execute'>,
  ): IntakeUnitOfWork => {
    const lookup = new IntakePublicationLookup(system);
    const directories = { members, placement, tasks, contactTask };
    // First statement of an applicant's read-committed tenant transaction: the deletion lock of the
    // organization, taken shared until the commit, then its intake state. A scheduling or a final
    // deletion (exclusive) waits for the submission or attachment decision to commit, or the write
    // waits for it and is refused like an unknown key (`intake-form.not-found`).
    const refuseStoppedIntake = async (organizationId: string): Promise<void> => {
      if (await intakeStopped.execute({ organizationId })) {
        throw new IntakeFormError({ kind: 'unavailable' });
      }
    };
    return {
      resolvePublicKey(key) {
        const context = getOrganizationContext();
        if (context?.organizationId !== null || context.actor.type !== 'system') {
          throw new Error('Intake publication lookup requires an unscoped system actor.');
        }
        return lookup.resolve(key);
      },
      run<T>(organizationId: string, work: (store: IntakeStore) => Promise<T>): Promise<T> {
        const normalizedId = organizationId.toLowerCase();
        const applicant = isApplicant();
        return inIntakeTenant(normalizedId, () =>
          tenant.run(async (scope) => {
            if (applicant) await refuseStoppedIntake(normalizedId);
            return work(createIntakeStore(scope, normalizedId, directories, outbox));
          }),
        );
      },
      read<T>(organizationId: string, work: (store: IntakeStore) => Promise<T>): Promise<T> {
        const normalizedId = organizationId.toLowerCase();
        const applicant = isApplicant();
        return inIntakeTenant(normalizedId, async () => {
          // A repeatable-read snapshot taken before a lock wait would miss the transition it
          // waited for, so an applicant's read checks first in a short read-committed transaction
          // of its own, then reads; it writes nothing.
          if (applicant) {
            await tenant.run(() => refuseStoppedIntake(normalizedId), {
              isolationLevel: 'read committed',
            });
          }
          return tenant.run(
            (scope) => work(createIntakeStore(scope, normalizedId, directories, outbox)),
            { readOnly: true, isolationLevel: 'repeatable read' },
          );
        });
      },
    };
  },
};
