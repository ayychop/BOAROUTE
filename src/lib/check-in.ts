import { getPref, setPref } from './prefs';

const DISMISSED_KEY = 'checkin.dismissed';

/**
 * True when the morning check-in banner was already dismissed for this calendar
 * date string (YYYY-MM-DD). Resets automatically the next day because the date
 * changes.
 */
export function wasCheckinDismissed(today: string): boolean {
  return getPref(DISMISSED_KEY) === today;
}

/**
 * Records the banner as dismissed for today; it will not reappear until tomorrow.
 * Pass `today` from DataProvider so the date is always consistent with the app's
 * working-day logic.
 */
export function dismissCheckin(today: string): void {
  setPref(DISMISSED_KEY, today);
}

/** Clears dismissal: the banner reappears on the next render. Used in tests only. */
export function clearCheckinDismissal(): void {
  setPref(DISMISSED_KEY, null);
}
