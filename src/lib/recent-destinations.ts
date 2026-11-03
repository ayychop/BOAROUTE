/**
 * The last few places you drove to, kept on the phone so the next journey
 * starts with one tap. Pure functions only: the screen keeps the list in
 * device preferences (see hooks/useRecentDestinations).
 */
export interface RecentDestination {
  /** What the person searched for or picked: "Wembley Stadium", "RG1 1AA". */
  label: string;
  /** The place's address line, when known. Shown under the label. */
  subtitle?: string;
  lat: number;
  lng: number;
  /** When it was last used (epoch ms). Newest first. */
  at: number;
}

export const RECENT_DESTINATIONS_PREF = 'route.recentDestinations';
/** How many are remembered. The brief asked for three to five. */
export const MAX_RECENT_DESTINATIONS = 5;
/** Two entries closer than this are the same place (a car park and its building). */
const SAME_PLACE_M = 60;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const key = (label: string) => label.trim().toLowerCase().replace(/\s+/g, ' ');

function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** True when `a` and `b` are the same remembered place: same name, or practically the same spot. */
export function samePlace(a: RecentDestination, b: RecentDestination): boolean {
  return key(a.label) === key(b.label) || metresBetween(a, b) <= SAME_PLACE_M;
}

/** Reads the saved list. Anything damaged or out of range is dropped; never throws. */
export function parseRecentDestinations(raw: string | null | undefined): RecentDestination[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: RecentDestination[] = [];
  for (const v of parsed as Record<string, unknown>[]) {
    if (!v || typeof v.label !== 'string' || !v.label.trim()) continue;
    if (!finite(v.lat) || !finite(v.lng) || Math.abs(v.lat) > 90 || Math.abs(v.lng) > 180) continue;
    const at = finite(v.at) ? v.at : 0;
    const entry: RecentDestination = { label: v.label.trim().slice(0, 120), lat: v.lat, lng: v.lng, at };
    if (typeof v.subtitle === 'string' && v.subtitle.trim()) entry.subtitle = v.subtitle.trim().slice(0, 160);
    out.push(entry);
  }
  return out.sort((a, b) => b.at - a.at).slice(0, MAX_RECENT_DESTINATIONS);
}

/**
 * Puts `entry` at the front. The same place used again moves up instead of
 * appearing twice, and the oldest falls off past the limit.
 */
export function rememberDestination(list: RecentDestination[], entry: RecentDestination, max = MAX_RECENT_DESTINATIONS): RecentDestination[] {
  if (!entry.label.trim() || !finite(entry.lat) || !finite(entry.lng)) return list;
  const rest = list.filter((r) => !samePlace(r, entry));
  return [entry, ...rest].slice(0, Math.max(1, max));
}

/** Drops one entry (the small cross on a chip). */
export function forgetDestination(list: RecentDestination[], entry: RecentDestination): RecentDestination[] {
  return list.filter((r) => !samePlace(r, entry));
}

export function serialiseRecentDestinations(list: RecentDestination[]): string {
  return JSON.stringify(list.slice(0, MAX_RECENT_DESTINATIONS));
}
