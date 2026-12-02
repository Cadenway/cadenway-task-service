import { describe, expect, it } from 'vitest';

import type { ImportSpaceStatuses } from '../../value-objects/import/import-space-statuses.value-object.js';
import { suggestStatus } from './status-suggestion.policy.js';

/** The statuses of "Produit": `review` renamed "Relecture", `testing` and `blocked` hidden. */
const PRODUIT: ImportSpaceStatuses = {
  triage: { name: null, hidden: false },
  backlog: { name: null, hidden: false },
  todo: { name: null, hidden: false },
  progress: { name: null, hidden: false },
  review: { name: 'Relecture', hidden: false },
  testing: { name: null, hidden: true },
  waiting: { name: null, hidden: false },
  blocked: { name: null, hidden: true },
  done: { name: null, hidden: false },
  cancelled: { name: null, hidden: false },
};

describe('suggestStatus: names of the space, keys, English names and categories', () => {
  it('matches the French name without regard to case, accents and spaces', () => {
    expect(suggestStatus('  a FAIRE ', null, PRODUIT)).toBe('todo');
    expect(suggestStatus('Terminé', null, PRODUIT)).toBe('done');
  });

  it('matches the name the space gives, and no longer the default one it replaced', () => {
    expect(suggestStatus('relecture', null, PRODUIT)).toBe('review');
    expect(suggestStatus('En revue', null, PRODUIT)).toBeNull();
  });

  it('matches a key and the English names of the contract', () => {
    expect(suggestStatus('progress', null, PRODUIT)).toBe('progress');
    expect(suggestStatus('Selected for Development', null, PRODUIT)).toBe('todo');
    expect(suggestStatus('Code review', null, PRODUIT)).toBe('review');
    expect(suggestStatus('Won’t do', null, PRODUIT)).toBe('cancelled');
    expect(suggestStatus('On hold', null, PRODUIT)).toBe('waiting');
  });

  it('never suggests a status the space no longer uses', () => {
    expect(suggestStatus('QA', null, PRODUIT)).toBeNull();
    expect(suggestStatus('Bloqué', null, PRODUIT)).toBeNull();
  });

  it('refines an unmatched Jira status by its category', () => {
    expect(suggestStatus('Awaiting deploy', 'In Progress', PRODUIT)).toBe('progress');
    expect(suggestStatus('Shipped', 'Done', PRODUIT)).toBe('done');
    expect(suggestStatus('Shipped', 'Unknown', PRODUIT)).toBeNull();
  });
});
