import type { OnboardingLanguage } from '../../value-objects/onboarding/onboarding-language.value-object.js';
import type { OnboardingPresetContent } from '../../value-objects/onboarding/onboarding-preset-content.value-object.js';
import type { OnboardingPresetKey } from '../../value-objects/onboarding/onboarding-preset-key.value-object.js';
import type { OnboardingPreset } from '../../value-objects/onboarding/onboarding-preset.value-object.js';

/**
 * English preset content: list and example task names are the table of
 * `POST /v1/me/onboarding/finish` (`openapi/public/tasks.yaml`); space descriptions are the
 * wizard's preset texts. `blank` has no list of its own: it reuses the ordinary first list of
 * `POST /v1/spaces`. The French content lives in the service's French catalog.
 */
const englishPresetContents = {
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
} as const satisfies Readonly<Record<OnboardingPresetKey, OnboardingPresetContent>>;

/** Returns the English content of a preset, the default when the request has no French tag. */
export function englishPresetContent(key: OnboardingPresetKey): OnboardingPresetContent {
  return englishPresetContents[key];
}

/**
 * Places the content of a preset, already in `language`: the first two examples go in the first
 * list; the third goes in Bugs for `dev` and in the first list otherwise. The first example is
 * `progress`, the others `todo` (`POST /v1/me/onboarding/finish`).
 */
export function getOnboardingPreset(
  key: OnboardingPresetKey,
  language: OnboardingLanguage,
  content: OnboardingPresetContent,
): OnboardingPreset {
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
