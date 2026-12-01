import { runWithOrganizationContext } from '@cadenway/nest-common';
import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';

import type { AddChecklistItem } from '../../../../application/use-cases/commands/checklist/add-checklist-item/add-checklist-item.use-case.js';
import type { DeleteChecklistItem } from '../../../../application/use-cases/commands/checklist/delete-checklist-item/delete-checklist-item.use-case.js';
import type { UpdateChecklistItem } from '../../../../application/use-cases/commands/checklist/update-checklist-item/update-checklist-item.use-case.js';
import { TaskRefusal } from '../../../../application/models/task/task-refusal.model.js';
import { ChecklistItemsController } from './checklist-items.controller.js';

const ORGANIZATION = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const CAMILLE = '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c24';
const ITEM = '019a7300-0000-7000-8000-000000000001';

/** Executes an HTTP mapping in Camille Martin's verified organization context. */
function asCamille<T>(work: () => Promise<T>): Promise<T> {
  return runWithOrganizationContext(
    { organizationId: ORGANIZATION, actor: { type: 'user', id: CAMILLE }, role: null, scopes: [] },
    work,
  );
}

/** A controller whose removal delegates to `execute`. */
function controllerWith(execute: ReturnType<typeof vi.fn>): ChecklistItemsController {
  return new ChecklistItemsController(
    {} as AddChecklistItem,
    {} as UpdateChecklistItem,
    { execute } as unknown as DeleteChecklistItem,
  );
}

describe('the checklist items controller: the removal of an item', () => {
  it('removes the item of the verified organization and answers the ETag of the new version', async () => {
    const execute = vi.fn().mockResolvedValue({ version: 13 });
    const setHeader = vi.fn();

    await asCamille(() =>
      controllerWith(execute).remove(
        { taskKey: 'CAD-482', checklistItemId: ITEM.toUpperCase() },
        '"12"',
        { setHeader } as unknown as Response,
      ),
    );

    expect(execute).toHaveBeenCalledWith({
      organizationId: ORGANIZATION,
      actorUserId: CAMILLE,
      taskKey: 'CAD-482',
      checklistItemId: ITEM,
      expectedVersions: [12],
    });
    expect(setHeader).toHaveBeenCalledWith('ETag', '"13"');
  });

  it('answers 404 checklist-item.not-found for an item the task does not hold, without an ETag', async () => {
    const execute = vi
      .fn()
      .mockRejectedValue(new TaskRefusal({ reason: 'checklist-item-not-found' }));
    const setHeader = vi.fn();

    await expect(
      asCamille(() =>
        controllerWith(execute).remove({ taskKey: 'CAD-482', checklistItemId: ITEM }, undefined, {
          setHeader,
        } as unknown as Response),
      ),
    ).rejects.toMatchObject({ problem: { status: 404, code: 'checklist-item.not-found' } });
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ expectedVersions: null }));
    expect(setHeader).not.toHaveBeenCalled();
  });
});
