// place-search: find landmarks, stations, businesses and addresses by name.
// Calls the Google Places API (New) Text Search server-side, so the key never
// ships in the app. One request per search (not per keystroke) keeps it cheap.
// Secret: GOOGLE_MAPS_API_KEY (the same one route-options uses; enable "Places API (New)" for it).
//
// SELF-CONTAINED ON PURPOSE: no imports at all, so it deploys from the Supabase
// Dashboard editor, which cannot resolve ../_shared/*. The place helpers below are a
// copy of supabase/functions/_shared/places.ts (a Jest test fails if they drift apart),
// and the HTTP and auth helpers are a copy of _shared/http.ts written with plain fetch.

// ---------------------------------------------------------------------------
// HTTP helpers (from _shared/http.ts)
// ---------------------------------------------------------------------------

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Returns the signed-in user's id, or null when the request is not authenticated. */
async function requireUser(req: Request): Promise<string | null> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return null;
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!url || !anonKey) return null;
  try {
    // Same check as supabase.auth.getUser(), without needing the supabase-js package.
    const res = await fetch(`${url.replace(/\/+$/, '')}/auth/v1/user`, {
      headers: { Authorization: authHeader, apikey: anonKey },
    });
    if (!res.ok) return null;
    const user = (await res.json().catch(() => null)) as { id?: unknown } | null;
    return typeof user?.id === 'string' && user.id ? user.id : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Places search helpers (from _shared/places.ts)
// ---------------------------------------------------------------------------

/** One place the person can pick: a landmark, station, business or address. */
interface PlaceSuggestion {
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
const PLACES_FIELD_MASK = 'places.id,places.displayName,places.formattedAddress,places.location,places.primaryTypeDisplayName';

const MAX_PLACE_RESULTS = 6;
/** Bias radius around the phone, in metres (Google's maximum is 50 000). */
const NEAR_RADIUS_M = 50_000;

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** Collapses whitespace; a search needs at least 3 letters to be worth a request. */
function cleanPlaceQuery(q: string): string {
  return q.replace(/\s+/g, ' ').trim().slice(0, 120);
}

function isSearchableQuery(q: string): boolean {
  return cleanPlaceQuery(q).length >= 3;
}

/** The Places API (New) "Text Search" body: UK first, near the phone when its position is known. */
function buildPlacesRequest(query: string, near?: { lat: number; lng: number } | null): Record<string, unknown> {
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
function parsePlacesResponse(data: unknown): PlaceSuggestion[] {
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
function describePlacesError(status: number, body: unknown): string {
  const err = (body as { error?: { status?: unknown; message?: unknown; details?: { reason?: unknown }[] } })?.error;
  const googleStatus = typeof err?.status === 'string' ? err.status : '';
  const reason = err?.details?.find((d) => typeof d?.reason === 'string')?.reason;
  const message = typeof err?.message === 'string' ? err.message.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[key]').slice(0, 200) : '';
  const label = [googleStatus, typeof reason === 'string' ? reason : ''].filter(Boolean).join(' / ');
  return `Google Places ${status}${label ? ` (${label})` : ''}${message ? `: ${message}` : ''}`;
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const userId = await requireUser(req);
  if (!userId) return json({ error: 'Please sign in again' }, 401);

  const key = (Deno.env.get('GOOGLE_MAPS_API_KEY') ?? '').trim();
  if (!key) {
    console.error('[place-search] NOT CONFIGURED: no GOOGLE_MAPS_API_KEY secret in this Supabase project.');
    return json({ error: 'Place search is not configured yet.', code: 'places_secret_missing', detail: 'The place-search function has no GOOGLE_MAPS_API_KEY secret in this Supabase project.' }, 503);
  }

  let query = '';
  let near: { lat: number; lng: number } | null = null;
  try {
    const body = (await req.json()) as { query?: unknown; near?: { lat?: unknown; lng?: unknown } | null };
    query = typeof body?.query === 'string' ? cleanPlaceQuery(body.query) : '';
    if (body?.near && Number.isFinite(Number(body.near.lat)) && Number.isFinite(Number(body.near.lng))) {
      near = { lat: Number(body.near.lat), lng: Number(body.near.lng) };
    }
  } catch {
    return json({ error: 'Invalid request' }, 400);
  }
  if (!isSearchableQuery(query)) return json({ error: 'Type at least 3 letters.' }, 400);

  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': PLACES_FIELD_MASK },
      body: JSON.stringify(buildPlacesRequest(query, near)),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const detail = describePlacesError(res.status, data);
      console.error('[place-search]', detail);
      return json({ error: 'Place search is unavailable right now.', code: 'places_upstream_failed', detail }, 502);
    }
    return json({ places: parsePlacesResponse(data) });
  } catch (error) {
    console.error('[place-search] failed:', error instanceof Error ? error.message : error);
    return json({ error: 'Place search is unavailable right now.', code: 'places_upstream_failed', detail: 'Google Places could not be reached.' }, 502);
  }
});
