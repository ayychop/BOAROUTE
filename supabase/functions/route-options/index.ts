// route-options: live-traffic driving options for a multi-stop day route.
// For every leg it asks the Google Routes API (TRAFFIC_AWARE_OPTIMAL, live
// traffic) for alternatives, falling back to Mapbox
// driving-traffic, then builds up to four whole-day options (recommended with
// country roads penalised, fastest, motorway, shortest) with turn-by-turn
// steps for the in-app navigator.
// Secrets: GOOGLE_MAPS_API_KEY (preferred) or MAPBOX_ACCESS_TOKEN.
import { corsHeaders, json, requireUser } from '../_shared/http.ts';
import {
  buildRouteOptions,
  describeGoogleError,
  googleRouteToMapbox,
  ROUTES_API_FIELD_MASK,
  routesApiToGoogle,
  type MapboxRoute,
  type RoutesApiRoute,
} from '../_shared/route-analysis.ts';

const MAX_POINTS = 12;

interface Point {
  lat: number;
  lng: number;
}

function parsePoints(body: unknown): Point[] {
  const points = (body as { points?: unknown })?.points;
  if (!Array.isArray(points) || points.length < 2 || points.length > MAX_POINTS) {
    throw new Error(`Send between 2 and ${MAX_POINTS} points`);
  }
  return points.map((p) => {
    const lat = Number((p as Point).lat);
    const lng = Number((p as Point).lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new Error('Invalid coordinates');
    }
    return { lat, lng };
  });
}

// The fuel-efficient reference route is often a distinct extra option. If a
// project or region refuses it, the leg is asked again without it.
let fuelEfficientRefused = false;

async function fetchGoogleLeg(from: Point, to: Point, key: string): Promise<MapboxRoute[]> {
  const request = async (withEco: boolean): Promise<Response> => {
    try {
      return await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': ROUTES_API_FIELD_MASK },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: from.lat, longitude: from.lng } } },
          destination: { location: { latLng: { latitude: to.lat, longitude: to.lng } } },
          travelMode: 'DRIVE',
          // Live traffic. TRAFFIC_UNAWARE would ignore current conditions.
          routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
          // Up to three alternatives besides the default route.
          computeAlternativeRoutes: true,
          ...(withEco ? { requestedReferenceRoutes: ['FUEL_EFFICIENT'] } : null),
          languageCode: 'en-GB',
          regionCode: 'GB',
          units: 'IMPERIAL',
        }),
      });
    } catch (e) {
      console.error('[route-options] Google Routes network error:', e instanceof Error ? e.message : e);
      throw new Error('Google Routes could not be reached');
    }
  };
  let res = await request(!fuelEfficientRefused);
  let data = await res.json().catch(() => null);
  // A bad key also answers 400, so only blame the fuel-efficient option when the key itself is fine.
  if (res.status === 400 && !fuelEfficientRefused && !describeGoogleError(res.status, data).reason?.startsWith('API_KEY')) {
    fuelEfficientRefused = true;
    res = await request(false);
    data = await res.json().catch(() => null);
  }
  if (!res.ok) {
    const info = describeGoogleError(res.status, data);
    console.error('[route-options] Google Routes error', JSON.stringify(info));
    const label = [info.googleStatus, info.reason].filter(Boolean).join(' / ');
    throw new Error(`Google Routes ${res.status}${label ? ` (${label})` : ''}${info.message ? `: ${info.message}` : ''}`);
  }
  const routes = (data?.routes ?? []) as RoutesApiRoute[];
  if (routes.length === 0) throw new Error('Google Routes returned no routes');
  return routes.map((r) => googleRouteToMapbox(routesApiToGoogle(r)));
}

async function fetchLeg(from: Point, to: Point, token: string): Promise<MapboxRoute[]> {
  const coords = `${from.lng},${from.lat};${to.lng},${to.lat}`;
  const params = new URLSearchParams({
    alternatives: 'true',
    steps: 'true',
    geometries: 'geojson',
    overview: 'simplified',
    access_token: token,
  });
  const res = await fetch(`https://api.mapbox.com/directions/v5/mapbox/driving-traffic/${coords}?${params}`);
  if (!res.ok) throw new Error(`Mapbox ${res.status}`);
  const data = await res.json();
  if (data.code !== 'Ok' || !Array.isArray(data.routes) || data.routes.length === 0) {
    throw new Error(`Mapbox returned ${data.code ?? 'no routes'}`);
  }
  return data.routes as MapboxRoute[];
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const userId = await requireUser(req);
  if (!userId) return json({ error: 'Please sign in again' }, 401);

  // Trimmed: a secret pasted with a trailing space or newline is invalid to Google, and an empty one counts as missing.
  const googleKey = (Deno.env.get('GOOGLE_MAPS_API_KEY') ?? '').trim();
  const token = (Deno.env.get('MAPBOX_ACCESS_TOKEN') ?? '').trim();
  // Presence only, never the values.
  console.log('[route-options] secrets', JSON.stringify({ GOOGLE_MAPS_API_KEY: googleKey ? `set (${googleKey.length} chars)` : 'MISSING', MAPBOX_ACCESS_TOKEN: token ? `set (${token.length} chars)` : 'MISSING' }));
  if (!googleKey && !token) {
    console.error('[route-options] NOT CONFIGURED: this Supabase project has no GOOGLE_MAPS_API_KEY or MAPBOX_ACCESS_TOKEN secret (Edge Functions > Secrets).');
    return json(
      { error: 'Live routing is not configured yet.', code: 'routing_secrets_missing', detail: 'The route-options function has neither a GOOGLE_MAPS_API_KEY nor a MAPBOX_ACCESS_TOKEN secret in this Supabase project.' },
      503,
    );
  }

  let points: Point[];
  try {
    points = parsePoints(await req.json());
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Invalid request' }, 400);
  }

  try {
    if (googleKey) {
      try {
        const legs = await Promise.all(points.slice(1).map((to, i) => fetchGoogleLeg(points[i], to, googleKey)));
        return json(buildRouteOptions(legs, new Date(), 'google'));
      } catch (error) {
        if (!token) throw error;
        console.error('[route-options] google failed, falling back to mapbox:', error instanceof Error ? error.message : error);
      }
    }
    const legs = await Promise.all(points.slice(1).map((to, i) => fetchLeg(points[i], to, token as string)));
    return json(buildRouteOptions(legs, new Date(), 'mapbox'));
  } catch (error) {
    console.error('[route-options] failed:', error instanceof Error ? error.message : error);
    return json({ error: 'Live traffic routing is unavailable right now.', code: 'routing_upstream_failed', detail: error instanceof Error ? error.message : String(error) }, 502);
  }
});
