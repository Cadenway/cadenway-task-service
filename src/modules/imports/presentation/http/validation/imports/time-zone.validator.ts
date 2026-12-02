import type { z } from 'zod';

/**
 * Adds an issue on `timeZone` for a zone the runtime does not know (`ImportCreation.timeZone`:
 * "An unknown zone answers `400 request.invalid`").
 */
export function knownTimeZone(body: { readonly timeZone: string }, context: z.RefinementCtx): void {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: body.timeZone });
  } catch {
    context.addIssue({
      code: 'custom',
      path: ['timeZone'],
      message: 'Expected a known IANA time zone.',
    });
  }
}
