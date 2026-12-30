/** Malaysia is UTC+8 all year. It has no daylight saving. */
const MALAYSIA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Malaysia's wall clock at `now`. Read it with the `getUTC…` methods, never the local ones. */
export function malaysiaClock(now: number): Date {
  return new Date(now + MALAYSIA_OFFSET_MS);
}

/** The game day at `now`, as YYYY-MM-DD. It changes at 12:00 AM Malaysia time. */
export function gameDay(now: number): string {
  return malaysiaClock(now).toISOString().slice(0, 10);
}

/** When a game day starts, in epoch milliseconds. */
export function dayStart(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) - MALAYSIA_OFFSET_MS;
}

/** When a game day is over: the first moment of the one after it. */
export function dayEnd(day: string): number {
  return dayStart(day) + DAY_MS;
}

/** When the next game day starts, in epoch milliseconds. Always later than `now`. */
export function nextDailyReset(now: number): number {
  const daysStarted = Math.floor((now + MALAYSIA_OFFSET_MS) / DAY_MS) + 1;
  return daysStarted * DAY_MS - MALAYSIA_OFFSET_MS;
}
