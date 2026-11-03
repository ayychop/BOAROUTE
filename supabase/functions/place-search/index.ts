// place-search: find landmarks, stations, businesses and addresses by name.
// Calls the Google Places API (New) Text Search server-side, so the key never
// ships in the app. One request per search (not per keystroke) keeps it cheap.
// Secret: GOOGLE_MAPS_API_KEY (the same one route-options uses; enable "Places API (New)" for it).
import { corsHeaders, json, requireUser } from '../_shared/http.ts';
import { PLACES_FIELD_MASK, buildPlacesRequest, cleanPlaceQuery, describePlacesError, isSearchableQuery, parsePlacesResponse } from '../_shared/places.ts';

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
