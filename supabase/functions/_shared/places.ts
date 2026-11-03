// Places search helpers shared by the place-search Edge Function and the app.
// Pure TypeScript (no Deno or React Native APIs) so Jest can test it.

/** One place the person can pick: a landmark, station, business or address. */
export interface PlaceSuggestion {
  /** Stable id for list keys and de-duplication. */
  id: string;
  /** "Wembley Stadium". */
  name: string;
  /** "Wembley, London HA9 0WS, UK". Empty when the provider gave none. */
  address: string;
  lat: number;
  lng: number;
  /** Short kind such as "Stadium" or "Train station", when known. */
  kind?: string;
  source: 'google' | 'osm' | 'postcode';
}

/** Fields we ask Google for; anything else is billed for nothing. */
export const PLACES_FIELD_MASK = 'places.id,places.displayName,places.formattedAddress,places.location,places.primaryTypeDisplayName';

export const MAX_PLACE_RESULTS = 6;
/** Bias radius around the phone, in metres (Google's maximum is 50 000). */
export const NEAR_RADIUS_M = 50_000;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Collapses whitespace; a search needs at least 3 letters to be worth a request. */
export function cleanPlaceQuery(q: string): string {
  return q.replace(/\s+/g, ' ').trim().slice(0, 120);
}

export function isSearchableQuery(q: string): boolean {
  return cleanPlaceQuery(q).length >= 3;
}

/** The Places API (New) "Text Search" body: UK first, near the phone when its position is known. */
export function buildPlacesRequest(query: string, near?: { lat: number; lng: number } | null): Record<string, unknown> {
  const body: Record<string, unknown> = {
    textQuery: cleanPlaceQuery(query),
    regionCode: 'GB',
    languageCode: 'en-GB',
    maxResultCount: MAX_PLACE_RESULTS,
  };
  if (near && finite(near.lat) && finite(near.lng) && Math.abs(near.lat) <= 90 && Math.abs(near.lng) <= 180) {
    body.locationBias = { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: NEAR_RADIUS_M } };
  }
  return body;
}

interface RawPlace {
  id?: unknown;
  displayName?: { text?: unknown } | null;
  formattedAddress?: unknown;
  location?: { latitude?: unknown; longitude?: unknown } | null;
  primaryTypeDisplayName?: { text?: unknown } | null;
}

/** Turns a Places API (New) response into suggestions. Bad rows are dropped. */
export function parsePlacesResponse(data: unknown): PlaceSuggestion[] {
  const places = (data as { places?: unknown })?.places;
  if (!Array.isArray(places)) return [];
  const out: PlaceSuggestion[] = [];
  for (const p of places as RawPlace[]) {
    const name = typeof p?.displayName?.text === 'string' ? p.displayName.text.trim() : '';
    const lat = p?.location?.latitude;
    const lng = p?.location?.longitude;
    if (!name || !finite(lat) || !finite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    const address = typeof p.formattedAddress === 'string' ? p.formattedAddress.trim() : '';
    const kind = typeof p.primaryTypeDisplayName?.text === 'string' ? p.primaryTypeDisplayName.text.trim() : '';
    out.push({
      id: typeof p.id === 'string' && p.id ? `g:${p.id}` : `g:${lat.toFixed(5)},${lng.toFixed(5)}`,
      name,
      address,
      lat,
      lng,
      ...(kind ? { kind } : null),
      source: 'google',
    });
  }
  return out.slice(0, MAX_PLACE_RESULTS);
}

/** A short, human reason for a Google failure, without ever echoing the key. */
export function describePlacesError(status: number, body: unknown): string {
  const err = (body as { error?: { status?: unknown; message?: unknown; details?: { reason?: unknown }[] } })?.error;
  const googleStatus = typeof err?.status === 'string' ? err.status : '';
  const reason = err?.details?.find((d) => typeof d?.reason === 'string')?.reason;
  const message = typeof err?.message === 'string' ? err.message.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[key]').slice(0, 200) : '';
  const label = [googleStatus, typeof reason === 'string' ? reason : ''].filter(Boolean).join(' / ');
  return `Google Places ${status}${label ? ` (${label})` : ''}${message ? `: ${message}` : ''}`;
}
