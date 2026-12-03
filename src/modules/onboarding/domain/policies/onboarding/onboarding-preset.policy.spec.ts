import { describe, expect, it } from 'vitest';

import type { OnboardingPresetKey } from '../../value-objects/onboarding/onboarding-preset-key.value-object.js';
import { getOnboardingPreset } from './onboarding-preset.policy.js';

/** The English table of `POST /v1/me/onboarding/finish`. */
const english = {
  dev: {
    lists: ['Backlog', 'Sprint 1', 'Bugs'],
    tasks: [
      'Define the scope of the first sprint',
      'Set up continuous integration',
      'Fix the sign-in bug',
    ],
    description: 'Backlog, sprint and bugs, with code review.',
    example: 'Example task from the “Software development” template.',
  },
  mkt: {
    lists: ['Editorial calendar', 'Campaigns'],
    tasks: [
      'Plan the December articles',
      'Prepare the back-to-school campaign',
      'Update the pricing page',
    ],
    description: 'Editorial calendar and campaigns.',
    example: 'Example task from the “Marketing” template.',
  },
  agency: {
    lists: ['Client projects', 'Requests'],
    tasks: [
      'Kick off the Studio Pixel project',
      'Approve the Lumen quote',
      'Send the meeting notes',
    ],
    description: 'One project per client, centralized requests.',
    example: 'Example task from the “Agency and clients” template.',
  },
  blank: {
    lists: [],
    tasks: [],
    description: 'A single empty list, over to you.',
    example: null,
  },
} as const;

/** The French table of `POST /v1/me/onboarding/finish`: the mockup's names, word for word. */
const french = {
  dev: {
    lists: ['Backlog', 'Sprint 1', 'Bugs'],
    tasks: [
      'Définir le périmètre du premier sprint',
      'Configurer l’intégration continue',
      'Corriger le bug de connexion',
    ],
    description: 'Backlog, sprint et bugs, avec revue de code.',
    example: 'Tâche d’exemple du modèle « Développement logiciel ».',
  },
  mkt: {
    lists: ['Calendrier éditorial', 'Campagnes'],
    tasks: [
      'Planifier les articles de décembre',
      'Préparer la campagne de rentrée',
      'Mettre à jour la page tarifs',
    ],
    description: 'Calendrier éditorial et campagnes.',
    example: 'Tâche d’exemple du modèle « Marketing ».',
  },
  agency: {
    lists: ['Projets clients', 'Demandes'],
    tasks: [
      'Lancer le projet Studio Pixel',
      'Valider le devis Lumen',
      'Envoyer le compte rendu de réunion',
    ],
    description: 'Un projet par client, demandes centralisées.',
    example: 'Tâche d’exemple du modèle « Agence et clients ».',
  },
  blank: {
    lists: [],
    tasks: [],
    description: 'Une seule liste vide, à vous de jouer.',
    example: null,
  },
} as const;

const presets: readonly OnboardingPresetKey[] = ['dev', 'mkt', 'agency', 'blank'];

const cases = [
  { tag: 'en', language: 'en', table: english },
  { tag: undefined, language: 'en', table: english },
  { tag: 'en-GB', language: 'en', table: english },
  { tag: 'de', language: 'en', table: english },
  { tag: 'fra', language: 'en', table: english },
  { tag: 'fr', language: 'fr', table: french },
  { tag: 'FR-ca', language: 'fr', table: french },
  { tag: 'fr-FR', language: 'fr', table: french },
] as const;

describe('getOnboardingPreset', () => {
  describe.each(cases)('with the language tag $tag', ({ tag, language, table }) => {
    it.each(presets)(`creates the %s lists and example tasks of the ${language} table`, (key) => {
      const preset = getOnboardingPreset(key, tag);
      const expected = table[key];

      expect(preset.language).toBe(language);
      expect(preset.listNames).toEqual(expected.lists);
      expect(preset.examples.map((task) => task.name)).toEqual(expected.tasks);
      expect(preset.spaceDescription).toBe(expected.description);
      expect(new Set(preset.examples.map((task) => task.description))).toEqual(
        new Set(expected.example === null ? [] : [expected.example]),
      );
    });
  });

  it.each(['dev', 'mkt', 'agency'] as const)(
    'places and orders the %s examples the same way in every language',
    (key) => {
      for (const tag of ['en', 'fr']) {
        const preset = getOnboardingPreset(key, tag);
        expect(preset.examples.map((task) => task.listIndex)).toEqual([
          0,
          0,
          key === 'dev' ? 2 : 0,
        ]);
        expect(preset.examples.map((task) => task.status)).toEqual(['progress', 'todo', 'todo']);
        expect(preset.examples.map((task) => task.priority)).toEqual([
          'moyenne',
          'moyenne',
          'moyenne',
        ]);
      }
    },
  );

  it('leaves the blank preset without a list of its own, so it reuses the ordinary first list', () => {
    expect(getOnboardingPreset('blank', 'fr')).toMatchObject({
      language: 'fr',
      listNames: [],
      examples: [],
    });
    expect(getOnboardingPreset('blank', undefined)).toMatchObject({
      language: 'en',
      listNames: [],
      examples: [],
    });
  });
});
