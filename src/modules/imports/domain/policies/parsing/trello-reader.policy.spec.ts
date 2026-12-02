import { describe, expect, it } from 'vitest';

import type { ImportReadingOptions } from '../../value-objects/import/import-reading-options.value-object.js';
import type { SourceDocument } from '../../value-objects/import/source-document.value-object.js';
import { PRODUIT_BOARD } from './import-sources.fixture.js';
import { readTrello } from './trello-reader.policy.js';

const options: ImportReadingOptions = {
  source: 'trello',
  fileName: 'produit.json',
  timeZone: 'Europe/Paris',
  dateOrder: 'day-first',
  columnFields: null,
};

function read(value: unknown): SourceDocument {
  const reading = readTrello(JSON.stringify(value), options);
  if (reading.kind !== 'read') throw new Error(`Expected a board, got ${reading.failure}`);
  return reading.document;
}

describe('readTrello: the JSON export of one board', () => {
  const document = read(PRODUIT_BOARD);

  it('creates one list named after the board', () => {
    expect(document.lists).toEqual([{ sourceRef: '64b1f0c2a1', name: 'Produit' }]);
    expect(document.columns).toEqual([]);
  });

  it('orders the cards by list position, then card position', () => {
    expect(document.items.map((item) => item.sourceRef)).toEqual([
      'Todo0001',
      'Blank001',
      'Abc12345',
      'KdP0qL2x',
      'Zx81mN0a',
      'Old00001',
    ]);
  });

  it('reads a card with its labels, members, dates, checklists and comments', () => {
    expect(document.items[2]).toMatchObject({
      name: 'Refondre l’écran de connexion SSO',
      description: 'Voir la **maquette**.',
      status: 'En cours',
      labels: ['Auth', 'green'],
      assignees: [{ value: 'camillemartin', displayName: 'Camille Martin', email: null }],
      dueDate: { value: '2026-11-20', unreadable: false },
      startDate: { value: '2026-11-10', unreadable: false },
      checklist: [
        { text: 'Maquette', done: true },
        { text: 'Bouton Google', done: true },
        { text: 'Recette', done: false },
      ],
      comments: [
        {
          author: { value: 'inesroux', displayName: 'Inès Roux', email: null },
          date: '2026-11-10',
          text: 'Maquette @camillemartin validée',
        },
        {
          author: { value: 'camillemartin', displayName: 'Camille Martin', email: null },
          date: '2026-11-11',
          text: 'Je reprends demain',
        },
      ],
      skip: null,
    });
  });

  it('turns a due instant into the date of the time zone and counts attachments', () => {
    expect(document.items[3]).toMatchObject({
      labels: ['Auth'],
      assignees: [{ value: 'inesroux' }],
      dueDate: { value: '2026-11-13', unreadable: false },
      attachmentCount: 1,
    });
  });

  it('skips archived cards, cards of archived lists and cards without a name', () => {
    expect(document.items.map((item) => item.skip)).toEqual([
      null,
      'name-missing',
      null,
      null,
      'archived',
      'archived',
    ]);
  });
});

describe('readTrello: files that are not board exports', () => {
  it('fails text that is not JSON', () => {
    expect(readTrello('{"name": "Produit",', options)).toEqual({
      kind: 'failed',
      failure: 'file-unreadable',
    });
  });

  it('refuses JSON that is not a board', () => {
    expect(readTrello('[1,2]', options)).toEqual({
      kind: 'failed',
      failure: 'format-unrecognized',
    });
    expect(readTrello('{"name":"Produit","lists":[]}', options)).toEqual({
      kind: 'failed',
      failure: 'format-unrecognized',
    });
  });

  it('tolerates members of unexpected types without failing', () => {
    const document = read({
      name: 42,
      lists: [null, { id: 'l', name: ['x'] }],
      cards: [
        { id: 'c', name: 'Carte', idList: 'l', idMembers: 'nope', labels: 'nope', due: 'tomorrow' },
      ],
      actions: 'nope',
    });
    expect(document.lists).toEqual([{ sourceRef: 'trello', name: 'Trello' }]);
    expect(document.items[0]).toMatchObject({
      name: 'Carte',
      status: null,
      assignees: [],
      labels: [],
      dueDate: { value: null, unreadable: true },
      skip: null,
    });
  });

  it('keeps 20,000 comments of many actions on one card and counts the others', () => {
    const actions = Array.from({ length: 25_000 }, (_, index) => ({
      type: 'commentCard',
      date: new Date(Date.UTC(2026, 10, 1) + index * 1_000).toISOString(),
      data: { text: `c${String(index)}`, card: { id: 'c' } },
      memberCreator: { username: 'camillemartin' },
    }));
    const started = performance.now();
    const document = read({
      name: 'Produit',
      lists: [{ id: 'l', name: 'À faire' }],
      cards: [{ id: 'c', name: 'Carte', idList: 'l' }],
      actions,
    });
    expect(performance.now() - started).toBeLessThan(2_000);
    expect(document.items[0]?.comments).toHaveLength(20_000);
    expect(document.items[0]?.omittedComments).toBe(5_000);
    expect(document.items[0]?.comments[0]?.text).toBe('c0');
  });

  it('spends the comment budget on kept cards only, whatever skipped cards come first', () => {
    const comment = (card: string, index: number) => ({
      type: 'commentCard',
      date: '2026-11-10T08:00:00.000Z',
      data: { text: `c${String(index)}`, card: { id: card } },
    });
    const document = read({
      name: 'Produit',
      lists: [
        { id: 'l', name: 'À faire', pos: 1 },
        { id: 'old', name: 'Archivée', closed: true, pos: 2 },
      ],
      cards: [
        { id: 'archived', name: 'Archivée', idList: 'l', closed: true, pos: 1 },
        { id: 'old-list', name: 'Liste archivée', idList: 'old', pos: 1 },
        { id: 'nameless', name: ' ', idList: 'l', pos: 2 },
        { id: 'kept', name: 'Gardée', idList: 'l', pos: 3 },
      ],
      actions: [
        ...Array.from({ length: 20_000 }, (_, index) => comment('archived', index)),
        ...Array.from({ length: 5_000 }, (_, index) => comment('old-list', index)),
        ...Array.from({ length: 5_000 }, (_, index) => comment('nameless', index)),
        ...Array.from({ length: 5_000 }, (_, index) => comment('absent', index)),
        ...Array.from({ length: 3 }, (_, index) => comment('kept', index)),
      ],
    });
    const kept = document.items.find((item) => item.name === 'Gardée');
    expect(kept?.comments).toHaveLength(3);
    expect(kept?.omittedComments).toBe(0);
    expect(
      document.items.filter((item) => item.skip !== null).map((item) => item.comments),
    ).toEqual([[], [], []]);
  });
});
