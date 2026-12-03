import { useSyncExternalStore } from 'react';
import { localDateString } from './budget';
import { getPref, setPref } from './prefs';
import { isWorkingDate } from './workdays';

/**
 * Whether the app may notify at a given moment. Three things silence it:
 *  - In a meeting: nothing at all until the person switches back.
 *  - Day off: nothing for the rest of today; it clears itself tomorrow.
 *  - Not a working day on their shift calendar (or weekly pattern).
 * Voice alerts for speed cameras are not covered: those are for the road.
 */
export type WorkStatus = 'working' | 'meeting' | 'dayoff';

export interface NotifyContext {
  meeting: boolean;
  /** YYYY-MM-DD of the day marked as a day off, or null. */
  dayOffDate: string | null;
  /** False until the working days are known, so nothing is blocked by a missing schedule. */
  scheduleKnown: boolean;
  shiftDates: readonly string[] | null;
  weekdays: readonly number[] | null;
}

/** The single rule every notification and alarm follows. */
export function canNotify(at: Date, ctx: NotifyContext): boolean {
  if (ctx.meeting) return false;
  if (ctx.dayOffDate && ctx.dayOffDate === localDateString(at)) return false;
  if (ctx.scheduleKnown && !isWorkingDate(at, ctx.shiftDates, ctx.weekdays)) return false;
  return true;
}

const MEETING_KEY = 'status.meeting';
const DAY_OFF_KEY = 'status.dayOff';
const SCHEDULE_KEY = 'status.schedule';

interface Schedule {
  shiftDates: string[] | null;
  weekdays: number[] | null;
}

let meeting: boolean | null = null;
let dayOffDate: string | null | undefined;
let schedule: Schedule | null | undefined;
const listeners = new Set<() => void>();

function loadSchedule(): Schedule | null {
  if (schedule !== undefined) return schedule;
  try {
    const raw = getPref(SCHEDULE_KEY);
    schedule = raw ? (JSON.parse(raw) as Schedule) : null;
  } catch {
    schedule = null;
  }
  return schedule;
}

export function notifyContext(): NotifyContext {
  if (meeting === null) meeting = getPref(MEETING_KEY) === 'true';
  if (dayOffDate === undefined) dayOffDate = getPref(DAY_OFF_KEY);
  const s = loadSchedule();
  return { meeting, dayOffDate: dayOffDate ?? null, scheduleKnown: s !== null, shiftDates: s?.shiftDates ?? null, weekdays: s?.weekdays ?? null };
}

export function notifyAllowedAt(at: Date): boolean {
  return canNotify(at, notifyContext());
}

export function workStatus(now = new Date()): WorkStatus {
  const ctx = notifyContext();
  if (ctx.meeting) return 'meeting';
  return ctx.dayOffDate === localDateString(now) ? 'dayoff' : 'working';
}

export function setWorkStatus(next: WorkStatus, now = new Date()): void {
  meeting = next === 'meeting';
  dayOffDate = next === 'dayoff' ? localDateString(now) : null;
  setPref(MEETING_KEY, meeting ? 'true' : null);
  setPref(DAY_OFF_KEY, dayOffDate);
  listeners.forEach((l) => l());
}

/** Remembers the person's working days so services outside React can check them. */
export function setNotifySchedule(shiftDates: readonly string[] | null | undefined, weekdays: readonly number[] | null | undefined): void {
  const next: Schedule = { shiftDates: shiftDates ? [...shiftDates] : null, weekdays: weekdays ? [...weekdays] : null };
  if (JSON.stringify(loadSchedule()) === JSON.stringify(next)) return;
  schedule = next;
  setPref(SCHEDULE_KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Re-renders when the status (or the working days behind it) changes. */
export function useWorkStatus(): WorkStatus {
  return useSyncExternalStore(subscribe, () => workStatus(), () => workStatus());
}
