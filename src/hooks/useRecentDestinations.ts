import { useSyncExternalStore } from 'react';
import { getPref, setPref } from '@/lib/prefs';
import { RECENT_DESTINATIONS_PREF, forgetDestination, parseRecentDestinations, rememberDestination, serialiseRecentDestinations, type RecentDestination } from '@/lib/recent-destinations';

let current: RecentDestination[] | null = null;
const listeners = new Set<() => void>();

function read(): RecentDestination[] {
  current ??= parseRecentDestinations(getPref(RECENT_DESTINATIONS_PREF));
  return current;
}

function write(next: RecentDestination[]) {
  current = next;
  setPref(RECENT_DESTINATIONS_PREF, serialiseRecentDestinations(next));
  for (const l of listeners) l();
}

/** Call when a journey starts: the place moves to the front of the quick-select list. */
export function saveRecentDestination(place: Omit<RecentDestination, 'at'>) {
  write(rememberDestination(read(), { ...place, at: Date.now() }));
}

export function removeRecentDestination(place: RecentDestination) {
  write(forgetDestination(read(), place));
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** The last few destinations, newest first, kept on the device. */
export function useRecentDestinations(): RecentDestination[] {
  return useSyncExternalStore(subscribe, read, read);
}
