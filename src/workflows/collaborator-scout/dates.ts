import { SCOUT_CEILINGS } from './contracts.js';

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** Calendar date `years` before `asOf` (UTC). 29 February moves to 28 February in non-leap years. */
export function subtractYears(asOf: string, years: number): string {
  if (!isIsoDate(asOf) || !Number.isInteger(years) || years < 0)
    throw new RangeError('invalid date arithmetic');
  const [year, month, day] = asOf.split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const target = new Date(Date.UTC(year - years, month - 1, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return target.toISOString().slice(0, 10);
}

/**
 * The works window ends on the frozen `asOf` date and defaults to five years, never more than ten.
 * Dates compare lexicographically because they are zero-padded ISO calendar dates.
 */
export function workWindow(
  asOf: string,
  years: number = SCOUT_CEILINGS.defaultWindowYears,
): { start: string; end: string } {
  if (years < 1 || years > SCOUT_CEILINGS.maxWindowYears)
    throw new RangeError('window must be between 1 and 10 years');
  return { start: subtractYears(asOf, years), end: asOf };
}

export const isWithinWindow = (
  date: string,
  window: { start: string; end: string },
): boolean => date >= window.start && date <= window.end;
