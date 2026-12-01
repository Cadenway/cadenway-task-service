import { describe, expect, it } from 'vitest';

import {
  ATELIER_NORD,
  CAMILLE,
  DESIGN,
  HUGO,
  InMemorySpaces,
  MARKETING,
  OTHER_ORGANIZATION,
  PRODUIT,
  atelierNordMembers,
  designState,
  marketingState,
  spaceGrantOf,
  spaceState,
} from '../../../spaces.fixture.js';
import { HandOverAwaitingSpaces } from './hand-over-awaiting-spaces.use-case.js';

/** What the use case records for a space it handed over: the system, not a member, acts. */
const SYSTEM = { type: 'system', id: 'task-service' } as const;

/** The second private space of Hugo Dubois, "Recherche" (RCH). */
const RECHERCHE = '019a7000-0000-7000-8000-000000000004';

/** The private space "Design" of Hugo Dubois, whose owner left while the owner of the organization was unknown. */
function awaitingDesign(): ReturnType<typeof designState> {
  return designState({ awaitingOwner: true });
}

describe('HandOverAwaitingSpaces: the owner of the organization takes the spaces that await one', () => {
  it('gives the space to Camille Martin, at the next version, no longer awaiting', async () => {
    const spaces = new InMemorySpaces({ spaces: [awaitingDesign()] });

    await new HandOverAwaitingSpaces(spaces, atelierNordMembers({ removed: [HUGO] })).execute({
      organizationId: ATELIER_NORD,
    });

    expect(spaces.spaces.get(DESIGN)).toEqual(
      designState({ ownerUserId: CAMILLE, version: 2, awaitingOwner: false }),
    );
  });

  it('appends space.updated for ownerUserId, by the system actor', async () => {
    const spaces = new InMemorySpaces({ spaces: [awaitingDesign()] });

    await new HandOverAwaitingSpaces(spaces, atelierNordMembers({ removed: [HUGO] })).execute({
      organizationId: ATELIER_NORD,
    });

    expect(spaces.events).toEqual([
      {
        kind: 'spaceUpdated',
        spaceId: DESIGN,
        version: 2,
        changed: ['ownerUserId'],
        actor: SYSTEM,
      },
    ]);
  });

  it('hands over every space that awaits an owner, with one event each', async () => {
    const second = designState({
      id: RECHERCHE,
      name: 'Recherche',
      prefix: 'RCH',
      awaitingOwner: true,
    });
    const spaces = new InMemorySpaces({ spaces: [awaitingDesign(), second] });

    await new HandOverAwaitingSpaces(spaces, atelierNordMembers({ removed: [HUGO] })).execute({
      organizationId: ATELIER_NORD,
    });

    expect([...spaces.spaces.values()].map((space) => space.ownerUserId)).toEqual([
      CAMILLE,
      CAMILLE,
    ]);
    expect(spaces.events.map((event) => event.kind)).toEqual(['spaceUpdated', 'spaceUpdated']);
  });

  it('makes the space visible to its new owner and to nobody else', async () => {
    const spaces = new InMemorySpaces({ spaces: [awaitingDesign()] });

    await new HandOverAwaitingSpaces(spaces, atelierNordMembers({ removed: [HUGO] })).execute({
      organizationId: ATELIER_NORD,
    });

    const [forCamille, forHugo] = await spaces.run((store) =>
      Promise.all(
        [CAMILLE, HUGO].map((userId) =>
          store.spaces.listVisible(ATELIER_NORD, { userId, role: 'member' }, null, 10),
        ),
      ),
    );
    expect(forCamille?.map((row) => row.space.snapshot.id)).toEqual([DESIGN]);
    expect(forHugo).toEqual([]);
  });
});

describe('HandOverAwaitingSpaces: nothing happens while the owner is unknown', () => {
  it('leaves the space awaiting, with no event', async () => {
    const spaces = new InMemorySpaces({ spaces: [awaitingDesign()] });

    await new HandOverAwaitingSpaces(
      spaces,
      atelierNordMembers({ removed: [HUGO], ownerKnown: false }),
    ).execute({ organizationId: ATELIER_NORD });

    expect(spaces.spaces.get(DESIGN)).toEqual(awaitingDesign());
    expect(spaces.events).toEqual([]);
  });

  it('does not fail and answers owner-unknown, so the job stops without a retry', async () => {
    const spaces = new InMemorySpaces({ spaces: [awaitingDesign()] });

    await expect(
      new HandOverAwaitingSpaces(
        spaces,
        atelierNordMembers({ removed: [HUGO], ownerKnown: false }),
      ).execute({ organizationId: ATELIER_NORD }),
    ).resolves.toEqual({ outcome: 'owner-unknown' });
  });
});

describe('HandOverAwaitingSpaces: the ownership lock and an owner the copy cannot name', () => {
  it('takes the ownership lock of the organization in its transaction before it reads the owner', async () => {
    const spaces = new InMemorySpaces({ spaces: [awaitingDesign()] });
    const members = atelierNordMembers({ removed: [HUGO] });

    await new HandOverAwaitingSpaces(spaces, members).execute({ organizationId: ATELIER_NORD });

    expect(members.journal).toEqual([`ownership ${ATELIER_NORD}`]);
    expect(members.ownerCalls).toEqual([ATELIER_NORD]);
  });

  it('answers none-left when the owner is unknown but no space awaits one, so the job completes', async () => {
    const spaces = new InMemorySpaces({ spaces: [designState()] });

    await expect(
      new HandOverAwaitingSpaces(spaces, atelierNordMembers({ ownerKnown: false })).execute({
        organizationId: ATELIER_NORD,
      }),
    ).resolves.toEqual({ outcome: 'none-left' });
  });
});

describe('HandOverAwaitingSpaces: one bounded batch per call', () => {
  it('hands over at most 100 spaces, the oldest first, and the next call takes the rest', async () => {
    const awaiting = Array.from({ length: 101 }, (_: unknown, index: number) =>
      designState({
        id: `019a7000-0000-7000-8000-${String(100_000_000_000 + index)}`,
        createdAt: new Date(Date.UTC(2026, 10, 1, 8, 0, index)),
        awaitingOwner: true,
      }),
    );
    const spaces = new InMemorySpaces({ spaces: awaiting });
    const handOver = new HandOverAwaitingSpaces(spaces, atelierNordMembers({ removed: [HUGO] }));

    expect(await handOver.execute({ organizationId: ATELIER_NORD })).toEqual({
      outcome: 'handed-over',
      handedOver: 100,
    });
    expect(
      [...spaces.spaces.values()].filter((space) => space.awaitingOwner).map((space) => space.id),
    ).toEqual([awaiting[100]?.id]);
    expect(await handOver.execute({ organizationId: ATELIER_NORD })).toEqual({
      outcome: 'handed-over',
      handedOver: 1,
    });
    expect(await handOver.execute({ organizationId: ATELIER_NORD })).toEqual({
      outcome: 'none-left',
    });
  });
});

describe('HandOverAwaitingSpaces: only the spaces that await an owner, in the organization, change', () => {
  it('leaves the private spaces that do not await an owner as they are', async () => {
    const spaces = new InMemorySpaces({ spaces: [designState()] });

    await new HandOverAwaitingSpaces(spaces, atelierNordMembers()).execute({
      organizationId: ATELIER_NORD,
    });

    expect(spaces.spaces.get(DESIGN)).toEqual(designState());
    expect(spaces.events).toEqual([]);
  });

  it('leaves the spaces of the whole organization as they are', async () => {
    const spaces = new InMemorySpaces({
      spaces: [spaceState({ ownerUserId: HUGO }), marketingState({ ownerUserId: HUGO })],
    });

    await new HandOverAwaitingSpaces(spaces, atelierNordMembers()).execute({
      organizationId: ATELIER_NORD,
    });

    expect(spaces.spaces.get(PRODUIT)).toEqual(spaceState({ ownerUserId: HUGO }));
    expect(spaces.spaces.get(MARKETING)).toEqual(marketingState({ ownerUserId: HUGO }));
    expect(spaces.events).toEqual([]);
  });

  it('leaves the spaces that await an owner in another organization as they are', async () => {
    const elsewhere = designState({ organizationId: OTHER_ORGANIZATION, awaitingOwner: true });
    const spaces = new InMemorySpaces({ spaces: [elsewhere] });

    await new HandOverAwaitingSpaces(spaces, atelierNordMembers()).execute({
      organizationId: ATELIER_NORD,
    });

    expect(spaces.spaces.get(DESIGN)).toEqual(elsewhere);
    expect(spaces.events).toEqual([]);
  });

  it('only clears the wait, with no version and no event, when the owner already owns the space', async () => {
    const spaces = new InMemorySpaces({
      spaces: [designState({ ownerUserId: CAMILLE, awaitingOwner: true })],
    });

    await new HandOverAwaitingSpaces(spaces, atelierNordMembers()).execute({
      organizationId: ATELIER_NORD,
    });

    expect(spaces.spaces.get(DESIGN)).toEqual(designState({ ownerUserId: CAMILLE }));
    expect(spaces.events).toEqual([]);
  });
});

describe('HandOverAwaitingSpaces: the same member event can be delivered again', () => {
  it('appends nothing and changes nothing the second time', async () => {
    const spaces = new InMemorySpaces({ spaces: [awaitingDesign()] });
    const handOver = new HandOverAwaitingSpaces(spaces, atelierNordMembers({ removed: [HUGO] }));
    await handOver.execute({ organizationId: ATELIER_NORD });
    const stored = new Map(spaces.spaces);
    const events = [...spaces.events];

    await handOver.execute({ organizationId: ATELIER_NORD });

    expect(spaces.spaces).toEqual(stored);
    expect(spaces.events).toEqual(events);
    expect(spaces.spaces.get(DESIGN)?.version).toBe(2);
  });

  it('hands over, once the owner is known, the spaces it left awaiting before', async () => {
    const spaces = new InMemorySpaces({ spaces: [awaitingDesign()] });
    await new HandOverAwaitingSpaces(
      spaces,
      atelierNordMembers({ removed: [HUGO], ownerKnown: false }),
    ).execute({ organizationId: ATELIER_NORD });

    await new HandOverAwaitingSpaces(spaces, atelierNordMembers({ removed: [HUGO] })).execute({
      organizationId: ATELIER_NORD,
    });

    expect(spaces.spaces.get(DESIGN)).toMatchObject({
      ownerUserId: CAMILLE,
      awaitingOwner: false,
      version: 2,
    });
    expect(spaces.events).toHaveLength(1);
  });
});

describe('HandOverAwaitingSpaces: a deleted space awaiting an owner passes without space.updated.v1', () => {
  /** The tombstone of a deletion by Hugo Dubois, before he left. */
  const tombstone = {
    deletedAt: new Date('2026-11-08T16:10:00Z'),
    deletedBy: { type: 'user', id: HUGO },
  } as const;

  it('gives the tombstone to the owner of the organization at the next version, and emits nothing', async () => {
    const spaces = new InMemorySpaces({
      spaces: [designState({ ...tombstone, awaitingOwner: true })],
    });

    await new HandOverAwaitingSpaces(spaces, atelierNordMembers({ removed: [HUGO] })).execute({
      organizationId: ATELIER_NORD,
    });

    expect(spaces.spaces.get(DESIGN)).toEqual(
      designState({ ...tombstone, ownerUserId: CAMILLE, version: 2 }),
    );
    expect(spaces.events).toEqual([]);
  });

  it('announces only the access event of the grant the new owner held on the tombstone', async () => {
    const spaces = new InMemorySpaces({
      spaces: [designState({ ...tombstone, awaitingOwner: true })],
      grants: [spaceGrantOf(DESIGN, CAMILLE, 'view')],
    });

    await new HandOverAwaitingSpaces(spaces, atelierNordMembers({ removed: [HUGO] })).execute({
      organizationId: ATELIER_NORD,
    });

    expect(spaces.grantsOf({ kind: 'space', spaceId: DESIGN })).toEqual([]);
    expect(spaces.events).toEqual([
      {
        kind: 'spaceAccessChanged',
        spaceId: DESIGN,
        version: 2,
        grants: [],
        changedUserIds: [CAMILLE],
        actor: SYSTEM,
      },
    ]);
  });
});
