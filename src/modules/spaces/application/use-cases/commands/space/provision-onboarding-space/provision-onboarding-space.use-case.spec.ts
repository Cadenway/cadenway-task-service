import { describe, expect, it } from 'vitest';

import {
  ATELIER_NORD,
  HUGO,
  InMemorySpaces,
  atelierNordMembers,
  fakeListTexts,
  spaceState,
} from '../../../spaces.fixture.js';
import { CreateList } from '../../list/create-list/create-list.use-case.js';
import { CreateSpace } from '../create-space/create-space.use-case.js';
import { ProvisionOnboardingSpace } from './provision-onboarding-space.use-case.js';

/**
 * The surrounding transaction the onboarding command opens. The in-memory store does not nest
 * transactions, so the inner creations commit to their own store, which the assertions read.
 */
function outerTransaction(): InMemorySpaces {
  return new InMemorySpaces({ spaces: [spaceState()] });
}

describe('ProvisionOnboardingSpace', () => {
  it('creates the first preset list at version one and emits ordinary events in order', async () => {
    const spaces = new InMemorySpaces({ spaces: [spaceState()] });
    const members = atelierNordMembers();
    const result = await new CreateSpace(spaces, members, fakeListTexts).executeForOnboarding(
      {
        organizationId: ATELIER_NORD,
        actorUserId: HUGO,
        name: 'Design',
        prefix: 'DES',
        description: null,
        color: 'violet',
        icon: null,
        visibility: 'organization',
      },
      'Backlog',
    );

    expect(spaces.lists.get(result.firstList.list.id)).toMatchObject({
      name: 'Backlog',
      version: 1,
    });
    expect(spaces.events.map((event) => event.kind)).toEqual(['spaceCreated', 'listCreated']);
  });

  it.each([
    ['fr', '[fr] First list'],
    ['FR-ca', '[fr] First list'],
    ['en', 'First list'],
    [undefined, 'First list'],
  ])(
    'creates only the ordinary first list, in the language %s, without preset lists',
    async (language, name) => {
      const spaces = new InMemorySpaces({ spaces: [spaceState()] });
      const members = atelierNordMembers();
      const provision = new ProvisionOnboardingSpace(
        outerTransaction(),
        new CreateSpace(spaces, members, fakeListTexts),
        new CreateList(spaces, members),
      );

      const result = await provision.execute({
        organizationId: ATELIER_NORD,
        actorUserId: HUGO,
        name: 'Design',
        prefix: 'DES',
        description: null,
        color: 'violet',
        listNames: [],
        language,
      });

      expect(result.listIds).toHaveLength(1);
      expect(spaces.lists.get(result.listIds[0] ?? '')).toMatchObject({ name, version: 1 });
    },
  );

  it('creates the preset lists in order whatever the language, the first one with the space', async () => {
    const spaces = new InMemorySpaces({ spaces: [spaceState()] });
    const members = atelierNordMembers();
    const provision = new ProvisionOnboardingSpace(
      outerTransaction(),
      new CreateSpace(spaces, members, fakeListTexts),
      new CreateList(spaces, members),
    );

    const result = await provision.execute({
      organizationId: ATELIER_NORD,
      actorUserId: HUGO,
      name: 'Design',
      prefix: 'DES',
      description: null,
      color: 'violet',
      listNames: ['Backlog', 'Sprint 1', 'Bugs'],
      language: 'fr',
    });

    expect(result.listIds.map((id) => spaces.lists.get(id)?.name)).toEqual([
      'Backlog',
      'Sprint 1',
      'Bugs',
    ]);
  });

  it('classifies a reserved prefix without exposing an internal error type', async () => {
    const spaces = new InMemorySpaces({ spaces: [spaceState()] });
    const members = atelierNordMembers();
    const provision = new ProvisionOnboardingSpace(
      spaces,
      new CreateSpace(spaces, members, fakeListTexts),
      new CreateList(spaces, members),
    );
    const error: unknown = await provision
      .execute({
        organizationId: ATELIER_NORD,
        actorUserId: HUGO,
        name: 'Design',
        prefix: 'CAD',
        description: null,
        color: 'violet',
        listNames: [],
      })
      .catch((failure: unknown) => failure);

    expect(ProvisionOnboardingSpace.refusalOf(error)).toEqual({
      reason: 'prefix-taken',
      prefix: 'CAD',
    });
  });
});
