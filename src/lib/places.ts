import { cleanPlaceQuery, MAX_PLACE_RESULTS, type PlaceSuggestion } from '../../supabase/functions/_shared/places';
import { isUkPostcode, normalisePostcode } from './geo';
import type { LatLng } from './types';

export type { PlaceSuggestion };

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** "train_station" becomes "Train station". */
function humanKind(type: unknown): string | undefined {
  if (typeof type !== 'string' || !type || type === 'yes') return undefined;
  const text = type.replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : undefined;
}

/** OpenStreetMap Nominatim search URL: UK only, several results, nudged towards the phone. */
export function nominatimUrl(query: string, near?: LatLng | null): string {
  const params = new URLSearchParams({ format: 'jsonv2', limit: String(MAX_PLACE_RESULTS), countrycodes: 'gb', q: cleanPlaceQuery(query) });
  if (near && finite(near.lat) && finite(near.lng)) {
    // A soft preference (bounded=0): results nearby rank first, results elsewhere still appear.
    const d = 0.5;
    params.set('viewbox', `${(near.lng - d).toFixed(4)},${(near.lat + d).toFixed(4)},${(near.lng + d).toFixed(4)},${(near.lat - d).toFixed(4)}`);
    params.set('bounded', '0');
  }
  return `https://nominatim.openstreetmap.org/search?${params}`;
}

/** Turns Nominatim rows into suggestions, dropping rows without a usable position. */
export function parseNominatimRows(rows: unknown): PlaceSuggestion[] {
  if (!Array.isArray(rows)) return [];
  const out: PlaceSuggestion[] = [];
  for (const r of rows as Record<string, unknown>[]) {
    const lat = Number(r?.lat);
    const lng = Number(r?.lon);
    if (!finite(lat) || !finite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const display = typeof r.display_name === 'string' ? r.display_name : '';
    const parts = display.split(',').map((s) => s.trim()).filter(Boolean);
    const name = (typeof r.name === 'string' && r.name.trim()) || parts[0] || '';
    if (!name) continue;
    // The address is the display name without its first part (the name itself).
    const address = (parts[0] === name ? parts.slice(1) : parts).join(', ');
    const kind = humanKind(r.type);
    out.push({
      id: r.place_id != null ? `o:${String(r.place_id)}` : `o:${lat.toFixed(5)},${lng.toFixed(5)}`,
      name,
      address,
      lat,
      lng,
      ...(kind ? { kind } : null),
      source: 'osm',
    });
  }
  return out.slice(0, MAX_PLACE_RESULTS);
}

/** A postcode typed in full is already a precise place; no search needed. */
export function postcodeSuggestion(text: string, point: LatLng): PlaceSuggestion {
  const postcode = normalisePostcode(text);
  return { id: `p:${postcode}`, name: postcode, address: 'UK postcode', lat: point.lat, lng: point.lng, kind: 'Postcode', source: 'postcode' };
}

export function looksLikePostcode(text: string): boolean {
  return isUkPostcode(text);
}

/** Joins result lists, best list first, dropping repeats of the same place. */
export function mergeSuggestions(...lists: PlaceSuggestion[][]): PlaceSuggestion[] {
  const seen = new Set<string>();
  const out: PlaceSuggestion[] = [];
  for (const s of lists.flat()) {
    const key = `${s.name.toLowerCase()}|${s.lat.toFixed(3)}|${s.lng.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out.slice(0, MAX_PLACE_RESULTS);
}

/** What the journey is called on the map and in the recent list. */
export function suggestionTitle(s: PlaceSuggestion): string {
  return s.name;
}
