import type { OnboardingLanguage } from '../../value-objects/onboarding/onboarding-language.value-object.js';
import type { OnboardingPresetKey } from '../../value-objects/onboarding/onboarding-preset-key.value-object.js';
import type { OnboardingPreset } from '../../value-objects/onboarding/onboarding-preset.value-object.js';
import { onboardingLanguageOf } from './onboarding-language.policy.js';

/** Text a preset creates in one language. */
interface PresetContent {
  // #region Properties
  /** Description of the created space. */
  readonly spaceDescription: string;

  /** List names in creation order; none for `blank`. */
  readonly listNames: readonly string[];

  /** Example task names in creation order and the description they share; none for `blank`. */
  readonly examples?: { readonly description: string; readonly names: readonly string[] };
  // #endregion
}

/**
 * Preset content by language. List and example task names are the English and French tables of
 * `POST /v1/me/onboarding/finish` (`openapi/public/tasks.yaml`), the French ones being the
 * mockup's names; space descriptions are the wizard's preset texts. `blank` has no list of its
 * own: it reuses the ordinary first list of `POST /v1/spaces`.
 */
const presetContents = {
  en: {
    dev: {
      spaceDescription: 'Backlog, sprint and bugs, with code review.',
      listNames: ['Backlog', 'Sprint 1', 'Bugs'],
      examples: {
        description: 'Example task from the “Software development” template.',
        names: [
          'Define the scope of the first sprint',
          'Set up continuous integration',
          'Fix the sign-in bug',
        ],
      },
    },
    mkt: {
      spaceDescription: 'Editorial calendar and campaigns.',
      listNames: ['Editorial calendar', 'Campaigns'],
      examples: {
        description: 'Example task from the “Marketing” template.',
        names: [
          'Plan the December articles',
          'Prepare the back-to-school campaign',
          'Update the pricing page',
        ],
      },
    },
    agency: {
      spaceDescription: 'One project per client, centralized requests.',
      listNames: ['Client projects', 'Requests'],
      examples: {
        description: 'Example task from the “Agency and clients” template.',
        names: [
          'Kick off the Studio Pixel project',
          'Approve the Lumen quote',
          'Send the meeting notes',
        ],
      },
    },
    blank: {
      spaceDescription: 'A single empty list, over to you.',
      listNames: [],
    },
  },
  fr: {
    dev: {
      spaceDescription: 'Backlog, sprint et bugs, avec revue de code.',
      listNames: ['Backlog', 'Sprint 1', 'Bugs'],
      examples: {
        description: 'Tâche d’exemple du modèle « Développement logiciel ».',
        names: [
          'Définir le périmètre du premier sprint',
          'Configurer l’intégration continue',
          'Corriger le bug de connexion',
        ],
      },
    },
    mkt: {
      spaceDescription: 'Calendrier éditorial et campagnes.',
      listNames: ['Calendrier éditorial', 'Campagnes'],
      examples: {
        description: 'Tâche d’exemple du modèle « Marketing ».',
        names: [
          'Planifier les articles de décembre',
          'Préparer la campagne de rentrée',
          'Mettre à jour la page tarifs',
        ],
      },
    },
    agency: {
      spaceDescription: 'Un projet par client, demandes centralisées.',
      listNames: ['Projets clients', 'Demandes'],
      examples: {
        description: 'Tâche d’exemple du modèle « Agence et clients ».',
        names: [
          'Lancer le projet Studio Pixel',
          'Valider le devis Lumen',
          'Envoyer le compte rendu de réunion',
        ],
      },
    },
    blank: {
      spaceDescription: 'Une seule liste vide, à vous de jouer.',
      listNames: [],
    },
  },
} as const satisfies Readonly<
  Record<OnboardingLanguage, Readonly<Record<OnboardingPresetKey, PresetContent>>>
>;

/**
 * Returns the first-launch content of a preset in the language of the `language` tag of
 * `OnboardingFinish`, English without it. The first two examples go in the first list; the third
 * goes in Bugs for `dev` and in the first list otherwise. The first example is `progress`, the
 * others `todo` (`POST /v1/me/onboarding/finish`).
 */
export function getOnboardingPreset(
  key: OnboardingPresetKey,
  languageTag: string | undefined,
): OnboardingPreset {
  const language = onboardingLanguageOf(languageTag);
  const content: PresetContent = presetContents[language][key];
  const examples = content.examples;
  return {
    language,
    spaceDescription: content.spaceDescription,
    listNames: [...content.listNames],
    examples:
      examples?.names.map((name, index) => ({
        name,
        listIndex: key === 'dev' && index === 2 ? 2 : 0,
        status: index === 0 ? 'progress' : 'todo',
        priority: 'moyenne',
        description: examples.description,
      })) ?? [],
  };
}
