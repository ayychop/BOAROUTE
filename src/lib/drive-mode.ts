import { formatCountdown, lockRemainingMs, type ActiveVisit } from './visit-timer';
import type { LatLng } from './types';

export type ClockState =
  /** No store chosen yet. */
  | { kind: 'pick'; label: string; sub: string }
  /** Ready to clock in at the chosen store. */
  | { kind: 'start'; label: string; sub: string }
  /** OM weekly limit used up at this store. */
  | { kind: 'limit'; label: string; sub: string }
  /** Clocked in, inside the 25-minute minimum. */
  | { kind: 'locked'; label: string; sub: string; remainingMs: number }
  /** Clocked in, free to clock out. */
  | { kind: 'complete'; label: string; sub: string };

/**
 * What the Screen Saver's big button does right now. It mirrors the store
 * page exactly: the same active visit, the same 25-minute lock and the same
 * weekly limit, so clocking in from either place is the same visit.
 */
export function clockButtonState(params: {
  activeVisit: ActiveVisit | null;
  storeId: string | null;
  storeName: string | null;
  activeStoreName: string | null;
  visitsLeft: number;
  now: number;
}): ClockState {
  const { activeVisit, storeId, storeName, activeStoreName, visitsLeft, now } = params;
  if (activeVisit) {
    const remainingMs = lockRemainingMs(activeVisit.startedAt, now);
    const at = activeStoreName ?? 'this store';
    if (remainingMs > 0) return { kind: 'locked', label: 'Clock Out', sub: `${at} · unlocks in ${formatCountdown(remainingMs)}`, remainingMs };
    return { kind: 'complete', label: 'Clock Out', sub: at };
  }
  if (!storeId) return { kind: 'pick', label: 'Clock In', sub: 'Tap to choose your store' };
  if (visitsLeft <= 0) return { kind: 'limit', label: 'Clock In', sub: `${storeName ?? 'This store'} · weekly limit reached` };
  return { kind: 'start', label: 'Clock In', sub: storeName ?? 'Your store' };
}

/** Shown when someone with no stores taps Clock In. */
export const NO_STORES_TITLE = 'No store assigned';
export const NO_STORES_MESSAGE = 'Please contact admin to assign a store.';

/** What a tap on the big button does. The button never ignores a tap. */
export type ClockTap =
  /** No stores on this profile: tell them to ask an admin. */
  | { action: 'no-stores' }
  /** Open the store picker. */
  | { action: 'pick-store' }
  | { action: 'limit' }
  /** Clocked in but still inside the minimum: explain when it unlocks. */
  | { action: 'locked'; remainingMs: number }
  | { action: 'start' }
  | { action: 'complete' };

/** Routes a tap on the button: nothing chosen goes to the picker (or to the "contact admin" message when there is nothing to pick). */
export function clockTapAction(state: ClockState, storeCount: number): ClockTap {
  switch (state.kind) {
    case 'pick':
      return storeCount > 0 ? { action: 'pick-store' } : { action: 'no-stores' };
    case 'limit':
      return { action: 'limit' };
    case 'locked':
      return { action: 'locked', remainingMs: state.remainingMs };
    case 'start':
      return { action: 'start' };
    case 'complete':
      return { action: 'complete' };
  }
}

/** "350 m" under a kilometre, otherwise miles ("2.4 mi"). */
export function formatDistance(metres: number): string {
  return metres < 1000 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1609.344).toFixed(1)} mi`;
}

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

export function metresBetween(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Arrived: within this of a store, the Screen Saver picks it on its own. */
export const ARRIVED_M = 400;

/** Stores with coordinates, nearest first, with their distance in metres. */
export function nearestStores<T extends { latitude: number | null; longitude: number | null }>(here: LatLng | null, stores: T[], limit = 6): { store: T; distanceM: number | null }[] {
  const located = stores.filter((s) => s.latitude != null && s.longitude != null);
  if (!here) return located.slice(0, limit).map((store) => ({ store, distanceM: null }));
  return located
    .map((store) => ({ store, distanceM: metresBetween(here, { lat: store.latitude!, lng: store.longitude! }) }))
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, limit);
}

/**
 * Every store for the picker: the ones whose name or address contain each word typed,
 * nearest first when the phone's position is known (stores without coordinates last, A to Z),
 * otherwise A to Z. Unlike nearestStores it never drops a store or cuts the list.
 */
export function pickableStores<T extends { name: string; address: string; latitude: number | null; longitude: number | null }>(
  here: LatLng | null,
  stores: readonly T[],
  query = '',
): { store: T; distanceM: number | null }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = stores
    .filter((s) => {
      const hay = `${s.name} ${s.address}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    })
    .map((store) => ({
      store,
      distanceM: here && store.latitude != null && store.longitude != null ? metresBetween(here, { lat: store.latitude, lng: store.longitude }) : null,
    }));
  return rows.sort((a, b) => {
    if (a.distanceM != null && b.distanceM != null) return a.distanceM - b.distanceM;
    if (a.distanceM != null) return -1;
    if (b.distanceM != null) return 1;
    return a.store.name.localeCompare(b.store.name, 'en', { sensitivity: 'base' });
  });
}

/** How far the logo block may drift, in points, to spare the screen. */
export const BURN_IN_RANGE = 18;

/**
 * Everything under the crest: its divider (21), the time (66) and the date (18), plus a
 * little slack. Keep in step with the styles in drive-mode.tsx (a test checks it).
 */
export const CREST_TEXT_BLOCK = 108;
/** The crest component is this many times its logo size tall. */
export const CREST_BOX_RATIO = 1.2;
/** Breathing room kept between the date and the dock (and the top bar), on top of the drift. */
export const CREST_GAP = 14;
export const CREST_MIN_LOGO = 72;

/**
 * The biggest logo that lets the whole block (crest, time and date) fit in the space the
 * dock leaves, with room to drift and a clear gap above the dock. `cap` is the largest
 * size wanted. Before the space is measured (0) it returns a safe middling size.
 */
export function crestLogoSize(cellHeight: number, cap: number): number {
  if (!(cellHeight > 0)) return Math.min(cap, 150);
  const free = cellHeight - CREST_TEXT_BLOCK - 2 * (BURN_IN_RANGE + CREST_GAP);
  // Rounded down, never up, so the block can only be a hair smaller than the space, never bigger.
  return Math.floor(Math.max(CREST_MIN_LOGO, Math.min(cap, free / CREST_BOX_RATIO)));
}

/**
 * Slow drift for the logo so a phone left on the dash all day never burns
 * the same pixels in. Returns an offset in points for a given minute.
 */
export function burnInOffset(minute: number, range = BURN_IN_RANGE): { x: number; y: number } {
  const t = minute / 7;
  return { x: Math.round(Math.sin(t) * range), y: Math.round(Math.cos(t * 1.3) * range) };
}
