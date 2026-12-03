import { buildMonthStatusList, monthFraction, monthSummary, storeMonthStatus } from '../src/lib/month-plan';
import type { RoutableStore } from '../src/lib/route-engine';

const store = (id: string, grade: 'A' | 'B' | 'C' | 'D'): RoutableStore => ({
  id, name: id, address: '', grade, assigned_manager: 'Joseph', latitude: 51, longitude: 0, last_visit_date: null,
});
const targets = { A: 4, B: 4, C: 2, D: 1 };

describe('month plan', () => {
  it('fraction runs 0 on day 1 to 1 on the last day', () => {
    expect(monthFraction(new Date(2026, 11, 1))).toBe(0);
    expect(monthFraction(new Date(2026, 11, 31))).toBe(1);
  });

  it('met target is done; early in the month nothing is behind', () => {
    expect(storeMonthStatus(4, 4, 0.5)).toBe('done');
    expect(storeMonthStatus(0, 4, 0.02)).toBe('on-track');
  });

  it('late in the month: unvisited is at risk, partly there is behind, on pace is on track', () => {
    expect(storeMonthStatus(0, 4, 0.75)).toBe('at-risk');
    expect(storeMonthStatus(2, 4, 0.75)).toBe('behind');
    expect(storeMonthStatus(3, 4, 0.75)).toBe('on-track');
  });

  it('sorts most urgent first and summarises', () => {
    const list = buildMonthStatusList([store('done', 'D'), store('late', 'A'), store('ok', 'C')], { done: { count: 1, last: null }, ok: { count: 1, last: null } }, targets, new Date(2026, 11, 28));
    expect(list.map((r) => r.store.id)).toEqual(['late', 'ok', 'done']);
    const s = monthSummary(list);
    expect(s).toMatchObject({ total: 3, done: 1 });
    expect(s.completionRatio).toBeCloseTo(1 / 3);
  });
});
