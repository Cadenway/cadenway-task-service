import { assertVersionMatch, parseIfMatch } from '@cadenway/nest-common';

/**
 * Reads the optional strong `If-Match` of an import write: the versions it accepts, or `null`
 * without the header or with `*`.
 *
 * @throws {ProblemException} `400 request.invalid` for a malformed header.
 */
export function importVersionCondition(header: string | undefined): readonly number[] | null {
  const condition = parseIfMatch(header);
  if (condition === undefined) {
    assertVersionMatch(condition, 0, { required: false });
    return null;
  }
  return condition === '*' ? null : condition;
}
