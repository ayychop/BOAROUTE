import { localDateString } from './budget';
import { getPref, setPref } from './prefs';
import type { VisitTally } from './route-engine';

/**
 * The day's stops, locked once planned. Without this the plan is rebuilt after
 * every visit and a finished store is simply replaced by a new one, so the day
 * never ends. A lock holds today's stores until midnight; completing a visit
 * takes that store off the list, and more stores are only added on request.
 */
export interface DayLock {
  /** Local date (YYYY-MM-DD) the lock belongs to; it stops applying the next day. */
  date: string;
  /** Plan type and stops chosen when it was made; changing either starts a fresh plan. */
  sig: string;
  /** Store ids planned for the day. */
  ids: string[];
  /** Stores already visited today when the plan was made, so "3 of 6" counts them. */
  baseDone: number;
}

const KEY = 'route.dayLock';

export function lockSignature(planType: string, maxStops: number): string {
  return `${planType}:${maxStops}`;
}

export function parseDayLock(raw: string | null): DayLock | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<DayLock>;
    if (typeof v.date !== 'string' || typeof v.sig !== 'string' || !Array.isArray(v.ids)) return null;
    return { date: v.date, sig: v.sig, ids: v.ids.filter((x): x is string => typeof x === 'string'), baseDone: Number.isFinite(v.baseDone) ? Number(v.baseDone) : 0 };
  } catch {
    return null;
  }
}

/** The lock applies only on the day it was made and for the same plan type and stop count. */
export function isLockCurrent(lock: DayLock | null, today: string, sig: string): lock is DayLock {
  return !!lock && lock.date === today && lock.sig === sig;
}

export function readCurrentLock(today: string, sig: string): DayLock | null {
  const lock = parseDayLock(getPref(KEY));
  return isLockCurrent(lock, today, sig) ? lock : null;
}

export function writeDayLock(lock: DayLock): void {
  setPref(KEY, JSON.stringify(lock));
}

/** Stores the person has already visited today (local date), by their most recent visit. */
export function visitedTodayIds(stores: readonly { id: string }[], tallies: Record<string, VisitTally | undefined>, today: string): Set<string> {
  const out = new Set<string>();
  for (const s of stores) {
    const last = tallies[s.id]?.last;
    if (last && localDateString(new Date(last)) === today) out.add(s.id);
  }
  return out;
}

export interface DayProgress {
  done: number;
  total: number;
  remaining: number;
}

/** "3 of 6 done": visits made today against the day's plan. */
export function dayProgress(lock: DayLock | null, doneToday: ReadonlySet<string>, remainingNow: number): DayProgress {
  if (!lock) return { done: doneToday.size, total: doneToday.size + remainingNow, remaining: remainingNow };
  const done = lock.baseDone + lock.ids.filter((id) => doneToday.has(id)).length;
  return { done, total: lock.baseDone + lock.ids.length, remaining: remainingNow };
}
