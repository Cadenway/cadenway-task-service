import { describe, expect, it } from 'vitest';

import type { OnboardingPresetKey } from '../../value-objects/onboarding/onboarding-preset-key.value-object.js';
import { englishPresetContent, getOnboardingPreset } from './onboarding-preset.policy.js';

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

const presets: readonly OnboardingPresetKey[] = ['dev', 'mkt', 'agency', 'blank'];

describe('getOnboardingPreset', () => {
  it.each(presets)('creates the %s lists and example tasks of the English table', (key) => {
    const preset = getOnboardingPreset(key, 'en', englishPresetContent(key));
    const expected = english[key];

    expect(preset.language).toBe('en');
    expect(preset.listNames).toEqual(expected.lists);
    expect(preset.examples.map((task) => task.name)).toEqual(expected.tasks);
    expect(preset.spaceDescription).toBe(expected.description);
    expect(new Set(preset.examples.map((task) => task.description))).toEqual(
      new Set(expected.example === null ? [] : [expected.example]),
    );
  });

  it.each(['dev', 'mkt', 'agency'] as const)(
    'places and orders the %s examples the same way whatever the language of the content',
    (key) => {
      const translated = {
        spaceDescription: 'Translated description.',
        listNames: ['One', 'Two', 'Three'],
        examples: { description: 'Translated example.', names: ['First', 'Second', 'Third'] },
      };
      for (const preset of [
        getOnboardingPreset(key, 'en', englishPresetContent(key)),
        getOnboardingPreset(key, 'fr', translated),
      ]) {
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
    expect(getOnboardingPreset('blank', 'fr', englishPresetContent('blank'))).toMatchObject({
      language: 'fr',
      listNames: [],
      examples: [],
    });
    expect(getOnboardingPreset('blank', 'en', englishPresetContent('blank'))).toMatchObject({
      language: 'en',
      listNames: [],
      examples: [],
    });
  });
});
