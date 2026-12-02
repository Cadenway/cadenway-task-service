/* Realistic exports of the tools an import reads, with the data of the mockup (Atelier Nord). */

/** The JSON export of the "Produit" board of Atelier Nord, the members Camille and Inès. */
export const PRODUIT_BOARD = {
  id: '64b1f0c2a1',
  name: 'Produit',
  lists: [
    { id: 'l-done', name: 'Terminé', closed: false, pos: 3 },
    { id: 'l-todo', name: 'À faire', closed: false, pos: 1 },
    { id: 'l-doing', name: 'En cours', closed: false, pos: 2 },
    { id: 'l-old', name: 'Vieilles idées', closed: true, pos: 4 },
  ],
  members: [
    { id: 'm-cm', username: 'camillemartin', fullName: 'Camille Martin' },
    { id: 'm-ir', username: 'inesroux', fullName: 'Inès Roux' },
  ],
  labels: [{ id: 'lab-auth', name: 'Auth', color: 'blue' }],
  cards: [
    {
      id: 'c-2',
      shortLink: 'KdP0qL2x',
      name: 'Écrire la doc SSO',
      desc: '',
      idList: 'l-doing',
      closed: false,
      pos: 2,
      idMembers: ['m-ir', 'm-unknown'],
      labels: [],
      idLabels: ['lab-auth'],
      due: '2026-11-12T23:30:00.000Z',
      start: null,
      attachments: [{ id: 'a-1', url: 'https://trello.com/a.png' }],
    },
    {
      id: 'c-1',
      shortLink: 'Abc12345',
      name: 'Refondre l’écran de connexion SSO',
      desc: 'Voir la **maquette**.',
      idList: 'l-doing',
      closed: false,
      pos: 1,
      idMembers: ['m-cm', 'm-cm'],
      labels: [
        { id: 'lab-auth', name: 'Auth', color: 'blue' },
        { id: 'lab-green', name: '', color: 'green' },
      ],
      due: '2026-11-20T09:00:00.000Z',
      start: '2026-11-10T09:00:00.000Z',
    },
    {
      id: 'c-0',
      shortLink: 'Todo0001',
      name: 'Préparer la démo',
      idList: 'l-todo',
      closed: false,
      pos: 5,
    },
    {
      id: 'c-3',
      shortLink: 'Zx81mN0a',
      name: 'Carte archivée',
      idList: 'l-done',
      closed: true,
      pos: 1,
    },
    {
      id: 'c-4',
      shortLink: 'Old00001',
      name: 'Idée oubliée',
      idList: 'l-old',
      closed: false,
      pos: 1,
    },
    { id: 'c-5', shortLink: 'Blank001', name: '   ', idList: 'l-todo', closed: false, pos: 9 },
  ],
  checklists: [
    {
      id: 'ck-2',
      idCard: 'c-1',
      pos: 2,
      checkItems: [{ name: 'Recette', state: 'incomplete', pos: 1 }],
    },
    {
      id: 'ck-1',
      idCard: 'c-1',
      pos: 1,
      checkItems: [
        { name: 'Bouton Google', state: 'complete', pos: 2 },
        { name: 'Maquette', state: 'complete', pos: 1 },
      ],
    },
  ],
  actions: [
    {
      type: 'commentCard',
      date: '2026-11-11T08:00:00.000Z',
      data: { text: 'Je reprends demain', card: { id: 'c-1' } },
      memberCreator: { username: 'camillemartin', fullName: 'Camille Martin' },
    },
    {
      type: 'commentCard',
      date: '2026-11-10T08:00:00.000Z',
      data: { text: 'Maquette @camillemartin validée', card: { id: 'c-1' } },
      memberCreator: { username: 'inesroux', fullName: 'Inès Roux' },
    },
    { type: 'updateCard', date: '2026-11-09T08:00:00.000Z', data: { card: { id: 'c-1' } } },
  ],
};

/** A Jira "Excel CSV (all fields)" export of the Atelier Nord project, trimmed to a few issues. */
export const JIRA_EXPORT = [
  'Summary,Issue key,Issue id,Parent id,Issue Type,Status,Status Category,Resolution,Priority,Assignee,Assignee Id,Labels,Labels,Due date,Original Estimate,Description,Comment,Comment,Attachment,Project key,Project name,Sprint',
  'Refondre l’écran de connexion SSO,CAD-482,10482,,Story,In Progress,In Progress,,High,Camille Martin,712020:cm,Auth,Front,12/Nov/26 6:00 PM,28800,"Le flux SSO **actuel**, à revoir.","10/Nov/26 9:15 AM;712020:ir;Maquette validée","11/Nov/26 2:00 PM;712020:cm;Merci, je reprends",https://jira/secure/attachment/1/sso.png,CAD,Atelier Nord,Sprint 14',
  'Ajouter le bouton Google,CAD-483,10483,10482,Sub-task,To Do,To Do,,Medium,,,,,,,,,,,CAD,Atelier Nord,Sprint 14',
  'Doublon du ticket SSO,CAD-490,10490,,Bug,Closed,Done,Duplicate,Lowest,Inès Roux,712020:ir,,,,,,,,,CAD,Atelier Nord,',
  ',CAD-491,10491,,Task,To Do,To Do,,Medium,,,,,,,,,,,CAD,Atelier Nord,',
  'Campagne de lancement,MKT-7,20007,,Task,Backlog,To Do,,Major,,,,,03/12/2026,,,,,,MKT,Marketing,',
].join('\r\n');

/**
 * A spreadsheet export whose `id` cells try to inject formulas into the report, with an unknown
 * status, a hidden status, a cycle of parents and a row without a name.
 */
export const ADVERSARIAL_CSV = [
  'id;Titre;Statut;Parent;Responsable;Échéance;Estimation',
  '"=HYPERLINK(""https://example.com"",""clic"")";Refondre la page;À faire;;camille.martin@ateliernord.fr;12/11/2026;1h30',
  '+33 6 12 34 56 78;Appeler le client;Peut-être;;;31/02/2026;bientôt',
  '-2+3;Boucle A;En cours;@SUM(A1:A9);;;',
  '@SUM(A1:A9);Boucle B;En cours;-2+3;;;',
  '"\t=1+1";Tab;Terminé;;;;',
  '"\t=1+1";Doublon;Terminé;;;;',
  '"\u0000=cmd|\' /C calc\'!A0";Caché;Annulé;;;;',
  '"CAD-12;x\ny";;À faire;;;;',
].join('\n');
