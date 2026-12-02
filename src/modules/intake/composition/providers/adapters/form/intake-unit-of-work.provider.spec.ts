import { getOrganizationContext, runWithOrganizationContext } from '@cadenway/nest-common';
import type { OrganizationContext } from '@cadenway/nest-common';
import type { TransactionScope } from '@cadenway/nest-common/database';
import { describe, expect, it, vi } from 'vitest';

import { IntakeFormError } from '../../../../domain/errors/form/intake-form.error.js';
import { intakeUnitOfWorkProvider } from './intake-unit-of-work.provider.js';

const organizationId = '019a7000-1a2b-7c3d-8e4f-5a6b7c8d9e01';
const otherOrganizationId = '019a7000-1a2b-7c3d-8e4f-5a6b7c8d9e02';
const listId = '019a7000-1a2b-7c3d-8e4f-5a6b7c8d9e03';
const editorUserId = '019a7000-1a2b-7c3d-8e4f-5a6b7c8d9e04';
const publicKey = 'T3Wf3e3VdFKPIsnP7t9m2kUuwtHTU2yXrP-Ekq11BRg';

const applicant: OrganizationContext = {
  organizationId: null,
  actor: { type: 'system', id: null },
  role: null,
  scopes: [],
};

const editor: OrganizationContext = {
  organizationId,
  actor: { type: 'user', id: editorUserId },
  role: 'member',
  scopes: [],
};

async function setup(stopped = false) {
  const system = {
    run: vi.fn().mockResolvedValue({ organizationId, listId }),
  };
  const intakeStopped = { execute: vi.fn().mockResolvedValue(stopped) };
  const tenant = {
    run: vi.fn(async (work: (scope: TransactionScope) => Promise<unknown>) =>
      work({ db: {} } as TransactionScope),
    ),
  };
  const delegate = { execute: vi.fn() };
  return {
    unit: await intakeUnitOfWorkProvider.useFactory(
      system,
      tenant,
      delegate,
      delegate,
      delegate,
      delegate,
      {},
      intakeStopped,
    ),
    system,
    tenant,
    intakeStopped,
  };
}

describe('Intake unit of work', () => {
  it('refuses to resolve a publication or rebind the tenant for an editor', async () => {
    const { unit, system, tenant } = await setup();
    runWithOrganizationContext(editor, () => {
      expect(() => unit.resolvePublicKey(publicKey)).toThrow();
      expect(() => unit.read(otherOrganizationId, vi.fn())).toThrow();
    });
    expect(system.run).not.toHaveBeenCalled();
    expect(tenant.run).not.toHaveBeenCalled();
  });

  it('enters the publication tenant only after the read-only system lookup', async () => {
    const { unit, system, tenant } = await setup();
    await runWithOrganizationContext(applicant, async () => {
      const target = await unit.resolvePublicKey(publicKey);
      expect(target).toEqual({ organizationId, listId });
      const inside = await unit.read(target?.organizationId ?? '', async () =>
        Promise.resolve(getOrganizationContext()),
      );
      expect(inside).toEqual({ ...applicant, organizationId });
      expect(getOrganizationContext()).toEqual(applicant);
    });

    expect(system.run).toHaveBeenCalledWith(expect.any(Function), { readOnly: true });
    expect(tenant.run).toHaveBeenCalledWith(expect.any(Function), {
      readOnly: true,
      isolationLevel: 'repeatable read',
    });
    expect(system.run.mock.invocationCallOrder[0]).toBeLessThan(
      tenant.run.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it.each(['run', 'read'] as const)(
    'refuses an applicant %s inside its tenant transaction once the deletion stopped the intake',
    async (method) => {
      const { unit, tenant, intakeStopped } = await setup(true);
      const work = vi.fn();
      await runWithOrganizationContext(applicant, async () => {
        await expect(unit[method](organizationId, work)).rejects.toEqual(
          new IntakeFormError({ kind: 'unavailable' }),
        );
      });

      expect(tenant.run).toHaveBeenCalledOnce();
      expect(intakeStopped.execute).toHaveBeenCalledExactlyOnceWith({ organizationId });
      expect(work).not.toHaveBeenCalled();
    },
  );

  it('checks an applicant read in a read-committed transaction before its repeatable-read snapshot', async () => {
    const { unit, tenant, intakeStopped } = await setup(false);
    await runWithOrganizationContext(applicant, async () => {
      await unit.read(organizationId, () => Promise.resolve('read'));
    });

    expect(tenant.run).toHaveBeenNthCalledWith(1, expect.any(Function), {
      isolationLevel: 'read committed',
    });
    expect(tenant.run).toHaveBeenNthCalledWith(2, expect.any(Function), {
      readOnly: true,
      isolationLevel: 'repeatable read',
    });
    expect(intakeStopped.execute.mock.invocationCallOrder[0]).toBeLessThan(
      tenant.run.mock.invocationCallOrder[1] ?? 0,
    );
  });

  it('checks the intake of an applicant first in its transaction, and never for an editor', async () => {
    const { unit, intakeStopped } = await setup(false);
    const order: string[] = [];
    intakeStopped.execute.mockImplementation(() => {
      order.push('check');
      return Promise.resolve(false);
    });
    await runWithOrganizationContext(applicant, async () => {
      await unit.run(organizationId, () => {
        order.push('work');
        return Promise.resolve();
      });
    });
    await runWithOrganizationContext(editor, async () => {
      await unit.run(organizationId, () => {
        order.push('editor');
        return Promise.resolve();
      });
    });

    expect(order).toEqual(['check', 'work', 'editor']);
  });
});
