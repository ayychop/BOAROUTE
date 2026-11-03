import { isSearchableQuery, cleanPlaceQuery, type PlaceSuggestion } from '../../supabase/functions/_shared/places';
import { isUkPostcode, normalisePostcode } from '@/lib/geo';
import { nominatimUrl, parseNominatimRows, postcodeSuggestion } from '@/lib/places';
import { isSupabaseConfigured, supabase } from '@/lib/supabaseClient';
import type { LatLng } from '@/lib/types';
import { describeFunctionError } from '@/services/functions';

export interface PlaceSearchResult {
  places: PlaceSuggestion[];
  /** Where the answer came from. "osm" means the Google lookup was unavailable. */
  via: 'google' | 'osm' | 'postcode';
  /** Why Google was skipped, for the console and the screen's small print. */
  note: string | null;
}

const USER_AGENT = 'BOAROUTE/1.0 (field route planner)';
const CACHE_TTL_MS = 10 * 60_000;
const CACHE_MAX = 40;
const cache = new Map<string, { at: number; result: PlaceSearchResult }>();

function cacheKey(query: string, near?: LatLng | null): string {
  // Position rounded to about 10 km: close enough to share an answer, not so loose it ignores where you are.
  const n = near ? `${near.lat.toFixed(1)},${near.lng.toFixed(1)}` : '-';
  return `${cleanPlaceQuery(query).toLowerCase()}|${n}`;
}

async function searchPostcode(text: string): Promise<PlaceSuggestion[]> {
  try {
    const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(normalisePostcode(text))}`);
    if (!res.ok) return [];
    const data = await res.json();
    if (!data?.result) return [];
    return [postcodeSuggestion(text, { lat: data.result.latitude, lng: data.result.longitude })];
  } catch {
    return [];
  }
}

async function searchOpenStreetMap(query: string, near?: LatLng | null): Promise<PlaceSuggestion[]> {
  const res = await fetch(nominatimUrl(query, near), { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`OpenStreetMap search failed (${res.status}).`);
  return parseNominatimRows(await res.json());
}

async function searchGoogle(query: string, near?: LatLng | null): Promise<PlaceSuggestion[]> {
  const { data, error } = await supabase.functions.invoke<{ places?: PlaceSuggestion[] }>('place-search', { body: { query, near: near ?? null } });
  if (error) {
    const info = await describeFunctionError('place-search', error);
    throw new Error(info.message);
  }
  return Array.isArray(data?.places) ? data.places : [];
}

/**
 * Finds places by name: "Wembley Stadium", "Kilburn Station", "Tesco Extra
 * Reading" or a postcode. A full postcode is looked up directly (free and
 * exact). Anything else goes to Google Places through the place-search function;
 * if that is not deployed, not configured or fails, OpenStreetMap answers so the
 * search never goes dead on the road. Never throws: an empty list means no match.
 */
export async function searchPlaces(query: string, near?: LatLng | null): Promise<PlaceSearchResult> {
  const q = cleanPlaceQuery(query);
  if (!isSearchableQuery(q)) return { places: [], via: 'osm', note: null };

  const key = cacheKey(q, near);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.result;

  const remember = (result: PlaceSearchResult) => {
    // Only keep answers that found something, so a flaky network is retried on the next keystroke.
    if (result.places.length > 0) {
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
      cache.set(key, { at: Date.now(), result });
    }
    return result;
  };

  if (isUkPostcode(q)) {
    const places = await searchPostcode(q);
    if (places.length > 0) return remember({ places, via: 'postcode', note: null });
  }

  let note: string | null = null;
  if (isSupabaseConfigured) {
    try {
      const places = await searchGoogle(q, near);
      if (places.length > 0) return remember({ places, via: 'google', note: null });
      note = 'Google found nothing; tried OpenStreetMap.';
    } catch (e) {
      note = e instanceof Error ? e.message : 'Google place search is unavailable.';
      console.log('[place-search] falling back to OpenStreetMap because:', note);
    }
  }

  try {
    const places = await searchOpenStreetMap(q, near);
    return remember({ places, via: 'osm', note });
  } catch (e) {
    console.log('[place-search] OpenStreetMap failed:', e instanceof Error ? e.message : e);
    return { places: [], via: 'osm', note: note ?? (e instanceof Error ? e.message : 'Search is unavailable.') };
  }
}
