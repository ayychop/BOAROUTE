import { storeTarget } from './frequency';
import type { RoutableStore, VisitTally } from './route-engine';
import type { GradeTargets } from './types';

/** How a store is performing against its monthly visit target. */
export type MonthStatus = 'done' | 'on-track' | 'behind' | 'at-risk';

export interface MonthStoreStatus {
  store: RoutableStore;
  /** Monthly visit target (0 = no target, always "done"). */
  target: number;
  /** Visits completed so far this month. */
  done: number;
  /** Remaining visits needed to hit the target. */
  remaining: number;
  status: MonthStatus;
}

export interface MonthSummary {
  total: number;
  done: number;
  onTrack: number;
  behind: number;
  atRisk: number;
  /** 0 to 1 share of stores with their target fully met. */
  completionRatio: number;
}

/**
 * How far through the calendar month today is, as a fraction 0 to 1.
 * Day 1 = 0, last day = 1.
 */
export function monthFraction(today: Date): number {
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  return daysInMonth <= 1 ? 1 : (today.getDate() - 1) / (daysInMonth - 1);
}

/**
 * Returns the status of a single store based on expected pace through the month.
 *
 * on-track  = at or ahead of expected pace (catching up counts)
 * behind    = 60-99% of expected pace, still catchable with a push
 * at-risk   = below 60% of expected pace, urgent
 */
export function storeMonthStatus(done: number, target: number, fraction: number): MonthStatus {
  if (target === 0 || done >= target) return 'done';
  // First 3% of the month: nothing can be behind yet
  if (fraction <= 0.03) return 'on-track';
  const expected = target * fraction;
  if (done >= expected) return 'on-track';
  if (done >= expected * 0.6) return 'behind';
  return 'at-risk';
}

/**
 * Returns the full month-status list for every store in the patch, sorted by
 * urgency so the most critical stores sit at the top:
 *   at-risk -> behind -> on-track -> done
 * Within each group, stores with more visits still needed come first.
 */
export function buildMonthStatusList(
  stores: readonly RoutableStore[],
  tallies: Record<string, VisitTally | undefined>,
  targets: GradeTargets,
  today: Date,
): MonthStoreStatus[] {
  const fraction = monthFraction(today);
  const ORDER: Record<MonthStatus, number> = { 'at-risk': 0, behind: 1, 'on-track': 2, done: 3 };
  return stores
    .map<MonthStoreStatus>((store) => {
      const tgt = storeTarget(store, targets);
      const done = tallies[store.id]?.count ?? 0;
      return { store, target: tgt, done, remaining: Math.max(0, tgt - done), status: storeMonthStatus(done, tgt, fraction) };
    })
    .sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.remaining - a.remaining);
}

/** Headline numbers for the month overview card. */
export function monthSummary(list: MonthStoreStatus[]): MonthSummary {
  const total = list.length;
  const done = list.filter((s) => s.status === 'done').length;
  const onTrack = list.filter((s) => s.status === 'on-track').length;
  const behind = list.filter((s) => s.status === 'behind').length;
  const atRisk = list.filter((s) => s.status === 'at-risk').length;
  return { total, done, onTrack, behind, atRisk, completionRatio: total > 0 ? done / total : 0 };
}
