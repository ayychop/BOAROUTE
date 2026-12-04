const mockPrefs = new Map<string, string>();
jest.mock('../src/lib/prefs', () => ({
  getPref: (k: string) => mockPrefs.get(k) ?? null,
  setPref: (k: string, v: string | null) => (v === null ? mockPrefs.delete(k) : mockPrefs.set(k, v)),
}));

import seed from '../src/data/seed-stores.json';
import { DEFAULT_FREQUENCIES } from '../src/lib/frequency';
import { dayProgress, isLockCurrent, lockSignature, parseDayLock, readCurrentLock, visitedTodayIds, writeDayLock } from '../src/lib/day-plan';
import { planDayRoute, type RoutableStore, type VisitTally } from '../src/lib/route-engine';
import type { Grade, Manager } from '../src/lib/types';

const HP13 = { lat: 51.640425, lng: -0.734715 };
const now = new Date(2026, 9, 12, 9, 0);
const today = '2026-10-12';

const stores: RoutableStore[] = (seed as { name: string; address: string; grade: string; manager: string; latitude: number; longitude: number }[])
  .filter((s) => s.manager === 'Joseph')
  .map((s, i) => ({ id: `s${i}`, name: s.name, address: s.address, grade: s.grade as Grade, assigned_manager: 'Joseph' as Manager, latitude: s.latitude, longitude: s.longitude, last_visit_date: null }));

describe('day lock', () => {
  beforeEach(() => mockPrefs.clear());

  it('applies only on the same day, plan type and stop count', () => {
    const sig = lockSignature('targeted', 6);
    const lock = { date: today, sig, ids: ['a'], baseDone: 0 };
    expect(isLockCurrent(lock, today, sig)).toBe(true);
    expect(isLockCurrent(lock, '2026-10-13', sig)).toBe(false); // resets the next day
    expect(isLockCurrent(lock, today, lockSignature('targeted', 8))).toBe(false);
    expect(isLockCurrent(lock, today, lockSignature('light', 6))).toBe(false);
    expect(isLockCurrent(null, today, sig)).toBe(false);
  });

  it('round-trips through storage and ignores junk', () => {
    const sig = lockSignature('targeted', 6);
    writeDayLock({ date: today, sig, ids: ['a', 'b'], baseDone: 1 });
    expect(readCurrentLock(today, sig)).toEqual({ date: today, sig, ids: ['a', 'b'], baseDone: 1 });
    expect(readCurrentLock('2026-10-13', sig)).toBeNull();
    expect(parseDayLock('not json')).toBeNull();
    expect(parseDayLock('{"date":1}')).toBeNull();
  });

  it('spots stores visited today by local date', () => {
    const tallies: Record<string, VisitTally> = { s0: { count: 1, last: new Date(2026, 9, 12, 8, 0).toISOString() }, s1: { count: 1, last: new Date(2026, 9, 11, 17, 0).toISOString() } };
    expect([...visitedTodayIds(stores.slice(0, 3), tallies, today)]).toEqual(['s0']);
  });

  it('reports progress against the plan', () => {
    const lock = { date: today, sig: 'x', ids: ['a', 'b', 'c', 'd', 'e', 'f'], baseDone: 0 };
    expect(dayProgress(lock, new Set(['a', 'b']), 4)).toEqual({ done: 2, total: 6, remaining: 4 });
    expect(dayProgress(null, new Set(['a']), 5)).toEqual({ done: 1, total: 6, remaining: 5 });
  });
});

describe('a locked day does not keep growing', () => {
  const plan = (tallies: Record<string, VisitTally>, extra: object) => planDayRoute(stores, tallies, DEFAULT_FREQUENCIES, HP13, { now, ...extra });

  it('six planned stores: after a visit five remain, not six with a new one', () => {
    const first = plan({}, { maxStops: 6 });
    expect(first.stops).toHaveLength(6);
    const ids = first.stops.map((s) => s.store.id);

    // Visit the first stop: it is now done today.
    const done = ids[0];
    const tallies: Record<string, VisitTally> = { [done]: { count: 99, last: now.toISOString() } };

    // The old behaviour: re-plan freely and a new store appears to fill the gap.
    const unlocked = plan(tallies, { maxStops: 6 });
    expect(unlocked.stops.map((s) => s.store.id).some((id) => !ids.includes(id))).toBe(true);

    // Locked: only the planned stores that are still to do.
    const remainingIds = ids.filter((id) => id !== done);
    const locked = plan(tallies, { maxStops: 6, excludeIds: [done], fixedIds: remainingIds });
    expect(locked.stops).toHaveLength(5);
    expect(locked.stops.every((s) => remainingIds.includes(s.store.id))).toBe(true);
  });

  it('counts down to zero as each store is finished', () => {
    const ids = plan({}, { maxStops: 6 }).stops.map((s) => s.store.id);
    const tallies: Record<string, VisitTally> = {};
    const doneIds: string[] = [];
    const counts: number[] = [];
    for (const id of ids) {
      tallies[id] = { count: 99, last: now.toISOString() };
      doneIds.push(id);
      counts.push(plan(tallies, { excludeIds: doneIds, fixedIds: ids.filter((x) => !doneIds.includes(x)) }).stops.length);
    }
    expect(counts).toEqual([5, 4, 3, 2, 1, 0]);
  });

  it('an empty fixed list plans nothing', () => {
    expect(plan({}, { maxStops: 6, fixedIds: [] }).stops).toHaveLength(0);
  });

  it('a store added on request joins the plan', () => {
    const ids = plan({}, { maxStops: 6 }).stops.map((s) => s.store.id);
    const extra = plan({}, { maxStops: 1, excludeIds: ids }).stops[0].store.id;
    expect(ids).not.toContain(extra);
    expect(plan({}, { fixedIds: [...ids, extra] }).stops).toHaveLength(7);
  });
});
