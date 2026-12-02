import { describe, expect, it } from 'vitest';

import {
  instantDate,
  isKnownTimeZone,
  readDateCell,
  readEstimateCell,
  readPriority,
  splitValues,
} from './import-cell.policy.js';

describe('readDateCell: ISO 8601, month names and numeric dates in the date order', () => {
  it('reads ISO dates and drops a time without offset', () => {
    expect(readDateCell('2026-11-12', 'day-first', 'Europe/Paris')).toEqual({
      value: '2026-11-12',
      unreadable: false,
    });
    expect(readDateCell('2026-11-12 23:30', 'day-first', 'Europe/Paris').value).toBe('2026-11-12');
  });

  it('turns an ISO instant with an offset into the date of the time zone', () => {
    expect(readDateCell('2026-11-12T23:30:00Z', 'day-first', 'Europe/Paris').value).toBe(
      '2026-11-13',
    );
    expect(readDateCell('2026-11-12T23:30:00+0100', 'day-first', 'Europe/Paris').value).toBe(
      '2026-11-12',
    );
  });

  it('reads the Jira date format with an English or French month name', () => {
    expect(readDateCell('12/Nov/26 10:30 AM', 'month-first', 'Europe/Paris').value).toBe(
      '2026-11-12',
    );
    expect(readDateCell('3/févr./2027', 'day-first', 'Europe/Paris').value).toBe('2027-02-03');
    expect(readDateCell('12 novembre 2026', 'day-first', 'Europe/Paris').value).toBe('2026-11-12');
  });

  it('reads a numeric date in the date order', () => {
    expect(readDateCell('03/11/2026', 'day-first', 'UTC').value).toBe('2026-11-03');
    expect(readDateCell('03/11/2026', 'month-first', 'UTC').value).toBe('2026-03-11');
    expect(readDateCell('2026/11/03', 'month-first', 'UTC').value).toBe('2026-11-03');
  });

  it('reports a date that does not exist or cannot be read', () => {
    expect(readDateCell('31/02/2026', 'day-first', 'UTC')).toEqual({
      value: null,
      unreadable: true,
    });
    expect(readDateCell('next friday', 'day-first', 'UTC').unreadable).toBe(true);
    expect(readDateCell('12/Foo/26', 'day-first', 'UTC').unreadable).toBe(true);
  });

  it('leaves an empty cell empty without an issue', () => {
    expect(readDateCell('  ', 'day-first', 'UTC')).toEqual({ value: null, unreadable: false });
  });
});

describe('instantDate and isKnownTimeZone', () => {
  it('writes an instant as the calendar date of the zone', () => {
    expect(instantDate('2026-11-12T23:30:00.000Z', 'Europe/Paris')).toBe('2026-11-13');
    expect(instantDate('not a date', 'Europe/Paris')).toBeNull();
  });

  it('knows IANA zones and refuses others', () => {
    expect(isKnownTimeZone('Europe/Paris')).toBe(true);
    expect(isKnownTimeZone('Mars/Olympus')).toBe(false);
    expect(isKnownTimeZone('')).toBe(false);
  });
});

describe('readEstimateCell: Jira seconds and CSV hours and minutes', () => {
  it('rounds Jira seconds up to minutes', () => {
    expect(readEstimateCell('5400', 'jira').value).toBe(90);
    expect(readEstimateCell('61', 'jira').value).toBe(2);
    expect(readEstimateCell('0', 'jira')).toEqual({ value: null, unreadable: false });
  });

  it('reads minutes, hours and both from a CSV cell', () => {
    expect(readEstimateCell('90', 'csv').value).toBe(90);
    expect(readEstimateCell('1h30', 'csv').value).toBe(90);
    expect(readEstimateCell('2 h', 'csv').value).toBe(120);
    expect(readEstimateCell('45 min', 'csv').value).toBe(45);
    expect(readEstimateCell('1,5h', 'csv').value).toBe(90);
  });

  it('reports an unreadable or oversized estimate', () => {
    expect(readEstimateCell('soon', 'csv').unreadable).toBe(true);
    expect(readEstimateCell('1h30', 'jira').unreadable).toBe(true);
    expect(readEstimateCell('3600060', 'jira').unreadable).toBe(true);
    expect(readEstimateCell('1001h', 'csv').unreadable).toBe(true);
  });
});

describe('readPriority and splitValues', () => {
  it('maps Jira priorities and, for CSV only, the Cadenway keys', () => {
    expect(readPriority('Highest', 'jira')).toBe('urgente');
    expect(readPriority(' major ', 'jira')).toBe('haute');
    expect(readPriority('Trivial', 'csv')).toBe('basse');
    expect(readPriority('Haute', 'csv')).toBe('haute');
    expect(readPriority('Haute', 'jira')).toBe('unmatched');
    expect(readPriority('', 'csv')).toBeNull();
  });

  it('splits on commas and semicolons', () => {
    expect(splitValues('Auth, Front;;  SSO ')).toEqual(['Auth', 'Front', 'SSO']);
  });
});
