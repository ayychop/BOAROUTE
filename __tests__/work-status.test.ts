const mockStore = new Map<string, string>();
jest.mock('../src/lib/prefs', () => ({
  getPref: (k: string) => mockStore.get(k) ?? null,
  setPref: (k: string, v: string | null) => (v === null ? mockStore.delete(k) : mockStore.set(k, v)),
}));

import { canNotify, notifyAllowedAt, setNotifySchedule, setWorkStatus, workStatus, type NotifyContext } from '../src/lib/work-status';

const MON = new Date(2026, 11, 14, 15, 0); // Monday 14 Dec 2026
const SAT = new Date(2026, 11, 19, 15, 0);
const base: NotifyContext = { meeting: false, dayOffDate: null, scheduleKnown: true, shiftDates: null, weekdays: [1, 2, 3, 4, 5] };

describe('canNotify', () => {
  it('allows a working day and blocks a day that is not one', () => {
    expect(canNotify(MON, base)).toBe(true);
    expect(canNotify(SAT, base)).toBe(false);
  });

  it('follows the exact shift calendar when one is saved', () => {
    const shift = { ...base, shiftDates: ['2026-12-19'] };
    expect(canNotify(SAT, shift)).toBe(true);
    expect(canNotify(MON, shift)).toBe(false);
  });

  it('blocks everything while in a meeting, on any day and at any time', () => {
    expect(canNotify(MON, { ...base, meeting: true })).toBe(false);
    expect(canNotify(new Date(2026, 11, 16, 9, 0), { ...base, meeting: true })).toBe(false);
  });

  it('a day off blocks only that date', () => {
    const off = { ...base, dayOffDate: '2026-12-14' };
    expect(canNotify(MON, off)).toBe(false);
    expect(canNotify(new Date(2026, 11, 15, 9, 0), off)).toBe(true);
  });

  it('does not block anything when the working days are not known yet', () => {
    expect(canNotify(SAT, { ...base, scheduleKnown: false })).toBe(true);
  });
});

describe('status switch', () => {
  it('Meeting stays on until switched back; Day off applies to today only', () => {
    setNotifySchedule(null, [1, 2, 3, 4, 5]);
    expect(workStatus(MON)).toBe('working');
    expect(notifyAllowedAt(MON)).toBe(true);

    setWorkStatus('meeting', MON);
    expect(workStatus(new Date(2026, 11, 15))).toBe('meeting'); // still on the next day
    expect(notifyAllowedAt(MON)).toBe(false);

    setWorkStatus('dayoff', MON);
    expect(workStatus(MON)).toBe('dayoff');
    expect(workStatus(new Date(2026, 11, 15, 8, 0))).toBe('working'); // clears itself tomorrow
    expect(notifyAllowedAt(MON)).toBe(false);

    setWorkStatus('working', MON);
    expect(notifyAllowedAt(MON)).toBe(true);
  });
});
